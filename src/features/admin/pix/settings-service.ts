import { getSupabase } from "@/lib/supabase/browser";
import type { PixSettings } from "../types";

export async function loadPixSettings(storeId: string): Promise<PixSettings | null> {
  const client = getSupabase(storeId);
  if (!client) throw new Error("Não foi possível conectar ao painel.");
  const { data, error } = await client.from("tenant_pix_settings")
    .select("store_id,enabled,key_type,key,receiver_name,receiver_city,updated_at")
    .eq("store_id", storeId).maybeSingle();
  if (error) throw new Error("Não foi possível carregar a configuração do Pix. Tente atualizar.");
  return data;
}
