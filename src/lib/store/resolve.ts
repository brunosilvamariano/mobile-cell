import { LEGACY_STORE_ID, type StoreConfig } from "./types";

export type PublicStoreRow = {
  id: string; name: string; slug: string; domain: string | null; logo_path: string | null;
  phone: string; instagram: string; directions: string; google_reviews: string;
  address: string; city: string; hours: string; email: string;
};

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Only the HTTP Host is accepted. Forwarded headers, paths and tenant query params are not selectors. */
export function normalizeStoreHost(value: string | null | undefined): string | null {
  if (!value || value.length > 300 || /[\s,/@\\?#%]/.test(value)) return null;
  const match = value.toLowerCase().match(/^(\[[a-f0-9:]+\]|[a-z0-9.-]+)(?::([0-9]{1,5}))?$/);
  if (!match || (match[2] && (Number(match[2]) < 1 || Number(match[2]) > 65535))) return null;
  const host = match[1].replace(/\.$/, "");
  if (localHosts.has(host)) return host;
  if (host.length > 253 || !host.includes(".") || !host.split(".").every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return null;
  return host;
}

function publicUrl(value: unknown): string {
  if (typeof value !== "string" || !value) return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch { return ""; }
}

export function publicStoreConfig(row: PublicStoreRow, storageUrl: (path: string) => string): StoreConfig {
  if (!row || !uuid.test(row.id) || typeof row.name !== "string" || !row.name.trim() || row.name.length > 120 || typeof row.slug !== "string")
    throw new Error("A identificação da loja não está disponível.");
  const isLegacy = row.id === LEGACY_STORE_ID;
  const path = typeof row.logo_path === "string" ? row.logo_path : "";
  const ownPath = new RegExp("^" + row.id + "/logos/[a-f0-9-]{36}[.]webp$");
  const logoPath = ownPath.test(path) || (isLegacy && /^logos\/[a-f0-9-]{36}[.]webp$/.test(path)) ? path : null;
  const logoUrl = logoPath ? publicUrl(storageUrl(logoPath)) : "";
  const text = (value: unknown) => typeof value === "string" ? value : "";
  return {
    id: row.id, name: row.name.trim(), slug: row.slug, domain: row.domain,
    logoPath, logoUrl: logoUrl || (isLegacy ? "/auria-mobile/logo.svg" : "/store-placeholder.svg"),
    iconUrl: logoUrl || (isLegacy ? "/auria-mobile/icon.svg" : "/store-placeholder.svg"),
    phone: typeof row.phone === "string" && /^\d{10,15}$/.test(row.phone) ? row.phone : "",
    instagram: publicUrl(row.instagram), directions: publicUrl(row.directions), googleReviews: publicUrl(row.google_reviews),
    address: text(row.address), city: text(row.city), hours: text(row.hours),
    email: typeof row.email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email) ? row.email : "",
    isLegacy,
  };
}

export type StoreResolver = {
  byDomain: (host: string) => Promise<PublicStoreRow | null>;
  byId: (id: string) => Promise<PublicStoreRow | null>;
  storageUrl: (path: string) => string;
  previewStoreId?: string;
  previewHosts?: string[];
  localPreview?: boolean;
};

export async function resolveStoreForHost(hostValue: string | null, resolver: StoreResolver): Promise<StoreConfig | null> {
  const host = normalizeStoreHost(hostValue);
  if (!host) return null;
  // A real registered domain is authoritative even when a deployment has a preview ID.
  if (!localHosts.has(host)) {
    const row = await resolver.byDomain(host);
    if (row) {
      if (normalizeStoreHost(row.domain) !== host) throw new Error("A identificação da loja não corresponde ao endereço.");
      return publicStoreConfig(row, resolver.storageUrl);
    }
  }
  const trustedPreview = (resolver.localPreview && localHosts.has(host)) ||
    (resolver.previewHosts || []).some(value => normalizeStoreHost(value) === host);
  if (!trustedPreview || !resolver.previewStoreId || !uuid.test(resolver.previewStoreId)) return null;
  const row = await resolver.byId(resolver.previewStoreId);
  if (!row || row.id !== resolver.previewStoreId) return null;
  return publicStoreConfig(row, resolver.storageUrl);
}
