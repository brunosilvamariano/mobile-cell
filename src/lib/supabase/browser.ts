import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database";
import { LEGACY_STORE_ID } from "@/lib/store/types";
const clients = new Map<string, SupabaseClient<Database>>();
export function getSupabase(storeId: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(storeId)) throw new Error("Loja não identificada.");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return null;
  const id = storeId.toLowerCase();
  let client = clients.get(id);
  if (!client) {
    client = id === LEGACY_STORE_ID ? createClient<Database>(url, key) : createClient<Database>(url, key, { auth: { storageKey: "clarideias-store-" + id + "-auth" } });
    clients.set(id, client);
  }
  return client;
}
