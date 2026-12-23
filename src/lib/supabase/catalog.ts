import { createClient } from "@supabase/supabase-js";
import type { Product } from "@/data/catalog";
import { withCurrentProductImages } from "@/lib/product-images";
import { getRequestStore } from "@/lib/store/server";
import type { StoreConfig } from "@/lib/store/types";

export async function getPublicCatalog(selectedStore?: StoreConfig): Promise<Product[]> {
  const store = selectedStore || await getRequestStore();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
    key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("A conexão da loja ainda precisa ser configurada.");
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, { ...init, cache: "no-store" }) },
  });
  const { data, error } = await client
    .from("store_catalog")
    .select("id,name,category,photos,price,installment,months,warranty,description,colors,color_photos,battery_health")
    .eq("store_id", store.id)
    .order("name");
  if (error) throw new Error("Não foi possível carregar o catálogo da loja.");
  // Only the existing managed Auria catalog receives its legacy image substitutions.
  return store.isLegacy ? (data as Product[]).map(withCurrentProductImages) : data as Product[];
}
