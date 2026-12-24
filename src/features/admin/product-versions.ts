import type { AdminProduct } from "./types";
import { modelName, productSlug, variantLabel } from "@/lib/product-models";
import { formatMoneyInput, parseMoneyInputCents } from "@/lib/money-input";
import { PRODUCT_TEXT_LIMITS, productTextErrors } from "@/lib/product-standards";
import { calculateCatalogInstallment, formatCardFeeBps, parseCardFeeInput, type CardFeePayer } from "./catalog-installment";

export type ProductVersionDraft = {
  id: string; label: string; selected: boolean; existing: boolean; stock: number;
  price: string; cost: string; installment: string; months: string; battery_health: string;
  card_fee_rate: string; card_fee_payer: CardFeePayer; installment_mode: "automatic" | "manual";
  manualInitialized: boolean; active: boolean;
};
export const storageOptions = ["64 GB", "128 GB", "256 GB", "512 GB", "1 TB", "2 TB"];
export const watchOptions = ["40 mm GPS", "41 mm GPS", "42 mm GPS", "44 mm GPS", "45 mm GPS", "46 mm GPS", "49 mm GPS + Cellular"];
const amount = (value: number | null | undefined) => value == null ? "" : formatMoneyInput(String(value / 100));
export function normalizeVersionLabel(value: string) {
  const label = value.trim().replace(/\s+/g, " ");
  const capacity = /^(\d+)\s*(GB|TB)$/i.exec(label);
  return capacity ? String(Number(capacity[1])) + " " + capacity[2].toUpperCase() : label;
}
export function emptyProductVersion(label: string, template?: ProductVersionDraft): ProductVersionDraft {
  return {
    id: crypto.randomUUID(), label, selected: false, existing: false, stock: 0,
    price: "", cost: "0,00", installment: "", months: template?.months ?? "12", battery_health: "",
    card_fee_rate: template?.card_fee_rate ?? "0,00", card_fee_payer: template?.card_fee_payer ?? "customer",
    installment_mode: "automatic", manualInitialized: false, active: template?.active ?? false,
  };
}
export function initialProductVersions(product: AdminProduct | null, catalog: AdminProduct[], storeId: string): ProductVersionDraft[] {
  const peers = product ? [product, ...catalog.filter(row => row.id !== product.id && row.store_id === storeId && row.category === product.category && productSlug(row) === productSlug(product))] : [];
  const versions: ProductVersionDraft[] = peers.map(row => ({
    id: row.id, label: normalizeVersionLabel(variantLabel(row)), selected: row.id === product?.id, existing: true, stock: row.stock,
    price: amount(row.price), cost: amount(row.cost), installment: amount(row.installment), months: String(row.months),
    battery_health: row.battery_health == null ? "" : String(row.battery_health),
    card_fee_rate: formatCardFeeBps(row.card_fee_bps ?? 0), card_fee_payer: row.card_fee_payer ?? "store",
    installment_mode: row.installment_mode ?? "manual", manualInitialized: row.installment_mode !== "automatic", active: row.active,
  }));
  if (!versions.length) versions.push({ ...emptyProductVersion("128 GB"), selected: true });
  const choices = product?.category === "Apple Watch" ? watchOptions : storageOptions;
  for (const label of choices) if (!versions.some(row => row.label === label)) versions.push(emptyProductVersion(label, versions[0]));
  return versions;
}
export function productVersionName(model: string, label: string) {
  const name = model.split(" · ")[0].trim();
  return label === "Padrão" ? name || "Nome do produto" : (name || "Nome do produto") + " · " + normalizeVersionLabel(label);
}
export function serializeProductVersions({ versions, model, category, description, warranty, photos, colors, colorPhotos, catalog, storeId }: {
  versions: ProductVersionDraft[]; model: string; category: string; description: string; warranty: string;
  photos: string[]; colors: string[]; colorPhotos: Record<string, string>; catalog: AdminProduct[]; storeId: string;
}) {
  const selected = versions.filter(row => row.selected);
  if (!model.split(" · ")[0].trim()) throw new Error("Informe o nome do modelo.");
  if (!selected.length || selected.length > 12) throw new Error("Selecione de 1 a 12 capacidades ou versões.");
  if (!photos.length) throw new Error("Adicione pelo menos uma foto do produto.");
  const names = new Set<string>();
  return selected.map(row => {
    const name = productVersionName(model, row.label);
    const textError = Object.values(productTextErrors({ name, description, warranty }))[0];
    if (textError) throw new Error(textError);
    if (!row.label.trim() || row.label.trim().length > 24 || row.label.includes(" · ")) throw new Error("Use até 24 caracteres na capacidade ou versão, sem o separador ·.");
    const normalized = name.toLocaleLowerCase("pt-BR");
    if (names.has(normalized)) throw new Error("Há capacidades ou versões repetidas. Confira a seleção.");
    names.add(normalized);
    const sameName = catalog.find(peer => peer.store_id === storeId && peer.id !== row.id && peer.category === category && productSlug(peer) === productSlug({ name, category } as AdminProduct) && normalizeVersionLabel(variantLabel(peer)).toLocaleLowerCase("pt-BR") === normalizeVersionLabel(row.label).toLocaleLowerCase("pt-BR"));
    if (sameName) throw new Error("A versão " + row.label + " de " + modelName(sameName) + " já está cadastrada. Abra o cadastro existente para editar.");
    try {
      const price = row.price.trim() ? parseMoneyInputCents(row.price) : null;
      if (price !== null && price < 1) throw new Error("Informe preço maior que zero ou deixe em branco para consulta.");
      const cost = parseMoneyInputCents(row.cost);
      if (!/^\d+$/.test(row.months) || Number(row.months) < 1 || Number(row.months) > 48) throw new Error("Informe de 1 a 48 parcelas inteiras.");
      const fee = parseCardFeeInput(row.card_fee_rate);
      if (!["customer", "store"].includes(row.card_fee_payer)) throw new Error("Escolha quem absorve a taxa da maquininha.");
      const installment = row.installment_mode === "automatic"
        ? price === null ? null : calculateCatalogInstallment(row.price, row.months, row.card_fee_rate, row.card_fee_payer).amount
        : row.installment.trim() ? parseMoneyInputCents(row.installment) : null;
      if (installment !== null && installment < 1) throw new Error("Informe parcela maior que zero ou deixe em branco.");
      let battery: number | null = null;
      if (category === "Seminovo" && row.battery_health.trim()) {
        if (!/^\d{1,3}$/.test(row.battery_health) || Number(row.battery_health) > 100) throw new Error("Informe saúde da bateria de 0 a 100%.");
        battery = Number(row.battery_health);
      }
      return {
        id: row.id, name, category, description, warranty: warranty.trim() || null,
        photos, colors, color_photos: Object.fromEntries(Object.entries(colorPhotos).filter(([color]) => colors.includes(color))),
        battery_health: battery, price, cost, installment, months: Number(row.months),
        card_fee_bps: fee, card_fee_payer: row.card_fee_payer, installment_mode: row.installment_mode, active: row.active,
      };
    } catch (error) { throw new Error(row.label + ": " + (error instanceof Error ? error.message : "Confira os valores desta versão.")); }
  });
}
export const modelInputLimit = PRODUCT_TEXT_LIMITS.model;
