import type { Product } from "@/data/catalog";
import { groupProducts, type ProductGroup } from "@/lib/product-models";
import type { AdminProduct } from "./types";
import { formatMoneyInput, parseMoneyInputCents } from "@/lib/money-input";

export type ProductPreviewFields = {
  name: string;
  price: string;
  installment: string;
  months: string;
  warranty: string;
  battery_health: string;
  description: string;
};

export function initialPreviewFields(product: AdminProduct | null): ProductPreviewFields {
  return {
    name: product?.name ?? "",
    price: product?.price == null ? "" : formatMoneyInput(String(product.price / 100)),
    installment: product?.installment == null ? "" : formatMoneyInput(String(product.installment / 100)),
    months: String(product?.months ?? 12),
    warranty: product?.warranty ?? "",
    battery_health: product?.category === "Seminovo" && product.battery_health != null ? String(product.battery_health) : "",
    description: product?.description ?? "",
  };
}

function numeric(value: string): number | null {
  const normalized = value.trim().replace(",", ".");
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function cents(value: string): number | null {
  try {
    const amount = parseMoneyInputCents(value);
    return amount > 0 ? amount : null;
  } catch { return null; }
}

function boundedInteger(value: string, min: number, max: number): number | null {
  const parsed = numeric(value);
  return parsed !== null && Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : null;
}

function publicProduct(product: AdminProduct): Product {
  return {
    id: product.id,
    name: product.name,
    category: product.category,
    description: product.description,
    photos: [...product.photos],
    colors: product.colors ? [...product.colors] : product.colors,
    color_photos: product.color_photos ? { ...product.color_photos } : product.color_photos,
    price: product.price,
    installment: product.installment,
    months: product.months,
    warranty: product.warranty,
    battery_health: product.battery_health ?? null,
  };
}

export function buildProductPreview({ id, storeId, category, fields, photos, colors, colorPhotos }: {
  id: string;
  storeId: string;
  category: string;
  fields: ProductPreviewFields;
  photos: string[];
  colors: string[];
  colorPhotos: Record<string, string>;
}, catalog: AdminProduct[] = []): { product: Product; group: ProductGroup } {
  const product: Product = {
    id,
    name: fields.name.trim() || "Nome do produto",
    category,
    description: fields.description,
    photos: [...photos],
    colors: [...colors],
    color_photos: Object.fromEntries(Object.entries(colorPhotos).filter(([color]) => colors.includes(color))),
    price: cents(fields.price),
    installment: cents(fields.installment),
    months: boundedInteger(fields.months, 1, 48) ?? 12,
    warranty: fields.warranty.trim() || null,
    battery_health: category === "Seminovo" ? boundedInteger(fields.battery_health, 0, 100) : null,
  };
  const peers = catalog.filter(peer => peer.store_id === storeId && peer.active === true && peer.id !== id).map(publicProduct);
  const group = groupProducts([...peers, product]).find(candidate => candidate.variants.some(variant => variant.id === id))!;
  return { product, group };
}
