import { cache } from "react";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { resolveStoreForHost, type PublicStoreRow } from "./resolve";
import type { StoreConfig } from "./types";

async function resolveConfiguredStore(host: string | null): Promise<StoreConfig | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("A conexão da loja ainda precisa ser configurada.");
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, { ...init, cache: "no-store" }) },
  });
  async function lookup(name: "resolve_storefront" | "storefront_config", args: Record<string, string>): Promise<PublicStoreRow | null> {
    const { data, error } = await client.rpc(name, args);
    if (error || !Array.isArray(data) || data.length > 1) throw new Error("Não foi possível identificar a loja agora.");
    return (data[0] || null) as PublicStoreRow | null;
  }
  return resolveStoreForHost(host, {
    byDomain: domain => lookup("resolve_storefront", { p_domain: domain }),
    byId: id => lookup("storefront_config", { p_store_id: id }),
    storageUrl: path => client.storage.from("brand-assets").getPublicUrl(path).data.publicUrl,
    previewStoreId: process.env.STOREFRONT_STORE_ID,
    previewHosts: [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL].filter((value): value is string => !!value),
    localPreview: process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test",
  });
}

/** React cache deduplicates metadata/layout/page within one render, never across hosts. */
export const getRequestStore = cache(async (): Promise<StoreConfig> => {
  const store = await resolveConfiguredStore((await headers()).get("host"));
  if (!store) notFound();
  return store;
});

export async function resolveRequestStore(request: Request): Promise<StoreConfig | null> {
  return resolveConfiguredStore(request.headers.get("host") || new URL(request.url).host);
}
