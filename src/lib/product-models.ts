import type { Product } from "@/data/catalog";
import details from "@/data/model-details.json";
import colorImages from "@/data/product-color-photos.json";
import watchFinishes from "@/data/watch-finishes.json";

export const modelName = (product: Product) => product.name.split(" · ")[0].trim();
export const variantLabel = (product: Product) => product.name.split(" · ").slice(1).join(" · ") || "Padrão";
export function productSlug(product: Product) {
  return (modelName(product) + "-" + product.category).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
export type ProductGroup = { slug: string; name: string; category: string; variants: Product[] };
export function groupProducts(products: Product[]): ProductGroup[] {
  const groups = new Map<string, ProductGroup>();
  for (const product of products) {
    const slug = productSlug(product);
    if (!groups.has(slug)) groups.set(slug, { slug, name: modelName(product), category: product.category, variants: [] });
    groups.get(slug)!.variants.push(product);
  }
  return [...groups.values()].map(group => ({ ...group, variants: [...group.variants].sort((a,b) => variantLabel(a).localeCompare(variantLabel(b), "pt-BR", { numeric: true })) }));
}
export function startingVariant(group: ProductGroup) {
  return [...group.variants].sort((a,b) => (a.price ?? Infinity) - (b.price ?? Infinity))[0];
}
export function modelDetails(product: Product) {
  return (details as Record<string, { source: string; colors: string[]; specs: string[][] }>)[modelName(product)];
}
export function productColors(product: Product): string[] {
  // An explicit empty list in the manager means no named color is being offered.
  const colors = product.colors ?? modelDetails(product)?.colors ?? [];
  return [...new Set(colors.map(color => currentColor(product, color)))];
}
export function currentColor(product: Product, color: string) {
  const finishes = (watchFinishes as Record<string,Record<string,{legacyColor:string}>>)[modelName(product)];
  return !finishes || finishes[color] ? color : Object.entries(finishes).find(([,finish])=>finish.legacyColor === color)?.[0] || color;
}
export function colorPhotoMap(product: Product): Record<string, string> {
  const defaults = (colorImages as Record<string, Record<string, string>>)[modelName(product)] || {};
  const custom = Object.fromEntries(Object.entries(product.color_photos || {}).map(([color,photo])=>[currentColor(product,color),photo]));
  return { ...defaults, ...custom };
}
export function photosForColor(product: Product, color: string): string[] {
  const photo = color && color !== "Sem preferência" ? colorPhotoMap(product)[currentColor(product,color)] : undefined;
  return photo ? [photo] : product.photos;
}
export function colorHex(color: string, product?: Product) {
  const name = color.toLowerCase();
  if (product?.category === "Apple Watch") {
    const bands: Record<string,string> = {azul:"#415573",rosa:"#ebcbd0",cinza:"#b5b3aa",argila:"#9a9085",estelar:"#e9e2d5",branco:"#f2f0e8","meia-noite":"#282e37",vermelho:"#bf233d"};
    if (bands[name]) return bands[name];
  }
  const finishes: Record<string,string> = {
    "prateado":"#d5d7d9", "estelar":"#e8dfcf", "branco":"#f2f1ed",
    "meia-noite":"#272e39", "grafite":"#555458", "ardósia":"#62615d",
    "preto brilhante":"#242528", "ultramarino":"#7176d9", "glacial":"#c4d5e5",
    "ouro rosa":"#d9b4a7", "rosa":"#e8b5ca", "bordô":"#733b48",
    "titânio natural":"#aaa497", "titânio deserto":"#c9aa91", "natural":"#b4aea2",
    "azul sierra":"#a6bfce", "verde alpino":"#596d5c", "verde-acinzentado":"#79a5a0",
    "titânio azul":"#47596c", "titânio branco":"#e0dfd9", "titânio preto":"#434440",
  };
  if (finishes[name]) return finishes[name];
  if (name === "argila") return "#a99d90";
  if (name === "cinza") return "#b4b1a8";
  if (/preto|meia-noite|grafite|ardósia/.test(name)) return "#34363a";
  if (/branco|prateado|estelar/.test(name)) return "#e3e0d7";
  if (/bordô|vermelho/.test(name)) return name.includes("bordô") ? "#75424e" : "#bd3446";
  if (/azul|ultramarino|glacial/.test(name)) return "#8aaec5";
  if (/verde/.test(name)) return "#7b9a89";
  if (/roxo/.test(name)) return "#887994";
  if (/rosa/.test(name)) return "#e2bfc4";
  if (/dourado|amarelo|ouro/.test(name)) return "#d1ba87";
  return "#b8ac9d";
}
export function colorDescription(product: Product, color: string) {
  const finish = (watchFinishes as Record<string,Record<string,{caseColor:string;bandColor:string}>>)[modelName(product)]?.[color];
  return finish ? "Pulseira: " + finish.bandColor + " · Caixa: " + finish.caseColor : "";
}
export function batteryHealthLabel(product: Product) {
  if (product.category !== "Seminovo") return "";
  const value = product.battery_health;
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 100 ? "Saúde da bateria: " + value + "%" : "Consultar saúde da bateria";
}
export const cartKey = (id: string, color: string) => id + "::" + encodeURIComponent(color);
export function changeCartQuantity(cart: Record<string, number>, key: string, delta: number) {
  const id = key.split("::")[0];
  const otherColors = Object.entries(cart).reduce((sum, [otherKey, quantity]) => sum + (otherKey !== key && otherKey.split("::")[0] === id ? quantity : 0), 0);
  return { ...cart, [key]: Math.max(0, Math.min(99 - otherColors, (cart[key] || 0) + delta)) };
}
export function shippingItems(lines: Product[], cart: Record<string, number>) {
  const totals = new Map<string, number>();
  for (const line of lines) {
    const id = line.id.split("::")[0];
    totals.set(id, (totals.get(id) || 0) + cart[line.id]);
  }
  return [...totals].map(([id, quantity]) => ({ id, quantity }));
}
export function cartProducts(products: Product[], cart: Record<string, number>): Product[] {
  return Object.keys(cart).flatMap(key => {
    const [id, encodedColor] = key.split("::");
    const product = products.find(p => p.id === id);
    if (!product || product.price === null || !Number.isInteger(cart[key]) || cart[key] < 1 || cart[key] > 99) return [];
    let color = "";
    try { color = encodedColor ? decodeURIComponent(encodedColor) : ""; } catch { return []; }
    color = currentColor(product, color);
    if (color && color !== "Sem preferência" && !productColors(product).includes(color)) return [];
    return [{ ...product, id: key, photos: photosForColor(product, color), name: product.name + (color ? " · Cor: " + color : "") }];
  });
}
