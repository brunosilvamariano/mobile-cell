import imageSources from "../../../docs/product-image-sources.json";
import colorPhotos from "@/data/product-color-photos.json";
import type { AdminProduct } from "./types";
import { normalizeVersionLabel } from "./product-versions";
import { parseMoneyInputCents } from "@/lib/money-input";

const canonical = (model: string) => model === "Apple Watch SE (2nd generation)" ? "Apple Watch SE 2" : model;
export const importModels = imageSources.map(row => canonical(row.model));
const key = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
export type ImportLine = { source: string; model: string; capacity: string; condition: string; price: string; colors: string[]; warning: string };
const modelPattern = /\b(?:iphone\s*\d{1,2}(?:\s*(?:pro\s*max|pro|plus|mini|air|e))?|(?:apple\s*)?watch\s*(?:ultra\s*\d*|se\s*\d*|series\s*\d+))\b/i;
const capacityPattern = /\b(?:(64|128|256|512)\s*(?:gb)?|([12])\s*tb|(40|41|42|44|45|46|49)\s*mm(?:\s*gps(?:\s*\+\s*cellular)?)?)\b/gi;
function detectedCondition(text: string) { return /\b(?:seminov[oa]s?|semi[- ]?nov[oa]s?|usad[oa]s?)\b/.test(text) ? "Seminovo" : /\b(?:lacrad[oa]s?|selad[oa]s?)\b/.test(text) ? "Lacrado" : ""; }
export function parseWhatsAppList(text: string): { items: ImportLine[]; unmatched: string[] } {
  if (!text.trim() || text.length > 12000) throw new Error("Cole uma lista de até 12.000 caracteres.");
  const items: ImportLine[] = [], unmatched: string[] = [];
  let model = "", condition = "";
  for (const source of text.split(/\r?\n/).filter(line => line.trim())) {
    const line = source.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[*_~]/g, " ").toLowerCase();
    const foundModel = modelPattern.exec(line), ownCondition = detectedCondition(line);
    if (foundModel) {
      const raw = foundModel[0].replace(/^watch/, "apple watch");
      model = importModels.find(name => key(name) === key(raw)) ?? raw;
    }
    if (ownCondition) condition = ownCondition;
    const withoutModel = line.replace(modelPattern, " ");
    const startsWithCapacity = /^(?:(?:64|128|256|512)\s*(?:gb\b|(?=\s*(?:[-–—:]|r\$)))|[12]\s*tb\b|(?:40|41|42|44|45|46|49)\s*mm\b)/.test(line.replace(/^[^a-z0-9]+/, ""));
    // A different brand or an unrecognized title must never inherit the last iPhone.
    if (!foundModel && !startsWithCapacity && !(ownCondition && !/\d/.test(line))) { unmatched.push(source); model = ""; continue; }
    const capacities = [...withoutModel.matchAll(capacityPattern)].filter(match => !/[\d.,]/.test(withoutModel[(match.index ?? 0) - 1] ?? "") && !/[\d.,]/.test(withoutModel[(match.index ?? 0) + match[0].length] ?? "") && (/gb|tb|mm/.test(match[0]) || !withoutModel.slice(0, match.index).includes("r$")));
    if (!capacities.length && !foundModel && ownCondition && !/\d/.test(line)) continue;
    if (!capacities.length && foundModel && !/r\$|\d{3,}/.test(withoutModel)) continue;
    if (!model || (!capacities.length && !foundModel)) { unmatched.push(source); continue; }
    const portions = capacities.length ? capacities : [null];
    for (let index = 0; index < portions.length; index++) {
      const match = portions[index];
      const start = match ? (match.index ?? 0) + match[0].length : 0;
      const end = portions[index + 1]?.index ?? withoutModel.length;
      const segment = withoutModel.slice(start, end);
      const capacity = match ? match[1] ? match[1] + " GB" : match[2] ? match[2] + " TB" : match[3] + " mm GPS" + (/cellular/.test(match[0]) ? " + Cellular" : "") : "";
      const explicit = [...segment.matchAll(/r\$\s*(\d[\d.]*?(?:,\d{1,2})?)(?![\d.,])/g)].map(value => value[1]);
      const plain = [...segment.replace(/\b\d+\s*(?:%|x)\b/g, "").matchAll(/(?<![\d.,])\b\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?\b|(?<![\d.,])\b\d{3,}(?:,\d{1,2})?\b/g)].map(value => value[0]);
      const candidates = explicit.length ? explicit : plain;
      const ambiguous = candidates.length !== 1 || /entrada|parcela|\b\d+\s*x\b/.test(segment);
      let price = !ambiguous ? candidates[0] : "";
      if (/^\d{1,3}(?:\.\d{3})+$/.test(price)) price += ",00";
      const rawColors = [...line.matchAll(/\b(?:preto|branco|azul(?: sierra)?|verde(?: alpino)?|rosa|roxo(?: profundo)?|vermelho|amarelo|prateado|dourado|grafite|estelar|meia[- ]noite|ultramarino|glacial|bordo|titanio (?:natural|preto|branco|azul|deserto))\b/g)].map(value => value[0]);
      const available = importModelColors(model);
      const colors = [...new Set(rawColors.map(color => available.find(name => key(name) === key(color)) ?? color))];
      items.push({ source, model, capacity, condition: /^apple watch/i.test(model) ? "Apple Watch" : ownCondition || condition, price, colors, warning: !price ? "Preço ausente ou ambíguo: confira o valor à vista." : !capacity ? "Capacidade não identificada." : "" });
      if (items.length > 25) throw new Error("Divida a lista em partes de até 25 versões.");
    }
  }
  if (!items.length) throw new Error("Não identifiquei aparelhos. Use modelo, capacidade e preço em cada linha, como iPhone 13 128 GB — R$ 2.000,00.");
  return { items, unmatched };
}
export function importProduct(row: ImportLine, storeId: string, id: string): AdminProduct {
  const source = imageSources.find(source => key(canonical(source.model)) === key(row.model));
  if (!source) throw new Error("Modelo sem foto conferida. Escolha um modelo da biblioteca ou cadastre pelo formulário completo.");
  const capacity = normalizeVersionLabel(row.capacity);
  if (!/^(64|128|256|512) GB$|^[12] TB$|^(40|41|42|44|45|46|49) mm GPS(?: \+ Cellular)?$/.test(capacity)) throw new Error("Confira a capacidade ou o tamanho desta versão.");
  if (!["Lacrado", "Seminovo", "Apple Watch"].includes(row.condition)) throw new Error("Escolha a condição do aparelho.");
  if (source.model.startsWith("Apple Watch") !== (row.condition === "Apple Watch")) throw new Error("Confira a categoria deste modelo.");
  if (source.model.startsWith("Apple Watch") !== capacity.includes(" mm GPS")) throw new Error("Use capacidade em GB/TB no celular e tamanho em mm no Apple Watch.");
  const price = parseMoneyInputCents(row.price);
  if (price < 1) throw new Error("Informe o preço à vista maior que zero.");
  const map = (colorPhotos as Record<string, Record<string, string>>)[canonical(source.model)] ?? {};
  const colors = [...new Set(row.colors.map(color => Object.keys(map).find(name => key(name) === key(color)) ?? ""))];
  if (colors.includes("")) throw new Error("Há uma cor sem foto conferida para este modelo. Revise as cores.");
  return { store_id: storeId, id, name: canonical(source.model) + " · " + capacity, category: row.condition, photos: colors.length === 1 ? [map[colors[0]]] : [source.local], colors, color_photos: Object.fromEntries(colors.map(color => [color, map[color]])), price, cost: 0, stock: 0, installment: null, months: 12, installment_mode: "manual", card_fee_bps: 0, card_fee_payer: "store", description: "", warranty: null, battery_health: null, active: false };
}
export function importDuplicate(product: AdminProduct, products: AdminProduct[]) {
  return products.some(other => other.store_id === product.store_id && key(other.name) === key(product.name) && other.category === product.category);
}
export function importModelColors(model: string) { return Object.keys((colorPhotos as Record<string, Record<string, string>>)[model] ?? {}); }
