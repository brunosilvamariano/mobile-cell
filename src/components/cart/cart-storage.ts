import type { StoreConfig } from "@/lib/store/types";

export type Cart = Record<string, number>;
type Scope = Pick<StoreConfig, "id" | "isLegacy">;
type StorageAccess = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export const privacyEventName = "storefront-privacy-change";
export type PrivacyChange = { storeId: string; rememberCart: boolean };
const legacyPrivacy = "zenatocell-privacy-v1";
const legacyCart = "zenatocell-cart";

export function cartKeys(storeId: string) {
  if (!storeId.trim()) throw new Error("A loja precisa ser identificada.");
  const prefix = "storefront:" + encodeURIComponent(storeId) + ":";
  return { cart: prefix + "cart-v1", privacy: prefix + "privacy-v1" };
}

function parsePrivacy(raw: string | null): boolean | null {
  try {
    const value: unknown = JSON.parse(raw || "null");
    return value && typeof value === "object" && "rememberCart" in value && typeof value.rememberCart === "boolean" ? value.rememberCart : null;
  } catch { return null; }
}

export function readPrivacyChoice(storage: StorageAccess, scope: Scope): boolean | null {
  const key = cartKeys(scope.id).privacy;
  const saved = storage.getItem(key);
  if (saved !== null) return parsePrivacy(saved);
  if (!scope.isLegacy) return null;
  const choice = parsePrivacy(storage.getItem(legacyPrivacy));
  if (choice !== null) {
    storage.setItem(key, JSON.stringify({ rememberCart: choice }));
    storage.removeItem(legacyPrivacy);
  }
  return choice;
}

function parseCart(raw: string | null): Cart {
  try {
    const value: unknown = JSON.parse(raw || "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter(([key, amount]) => key.length > 0 && key.length < 240 && typeof amount === "number" && Number.isInteger(amount) && amount > 0 && amount <= 99));
  } catch { return {}; }
}

export function readStoreCart(storage: StorageAccess, scope: Scope): { cart: Cart; remember: boolean } {
  const remember = readPrivacyChoice(storage, scope) === true;
  if (!remember) return { cart: {}, remember: false };
  const key = cartKeys(scope.id).cart;
  let raw = storage.getItem(key);
  if (raw === null && scope.isLegacy) {
    raw = storage.getItem(legacyCart);
    if (raw !== null) {
      storage.setItem(key, JSON.stringify(parseCart(raw)));
      storage.removeItem(legacyCart);
    }
  }
  return { cart: parseCart(raw), remember: true };
}

export function savePrivacyChoice(storage: StorageAccess, scope: Scope, rememberCart: boolean) {
  const keys = cartKeys(scope.id);
  storage.setItem(keys.privacy, JSON.stringify({ rememberCart }));
  if (!rememberCart) storage.removeItem(keys.cart);
  if (scope.isLegacy) {
    storage.removeItem(legacyPrivacy);
    if (!rememberCart) storage.removeItem(legacyCart);
  }
}

export function persistStoreCart(storage: StorageAccess, scope: Scope, cart: Cart): boolean {
  // Another tab may have withdrawn consent since this component last rendered.
  if (readPrivacyChoice(storage, scope) !== true) return false;
  storage.setItem(cartKeys(scope.id).cart, JSON.stringify(cart));
  return true;
}
