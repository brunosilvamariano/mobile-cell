import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database";
import { handleCreateMember } from "@/features/admin/create-member.server";
import { resolveRequestStore } from "@/lib/store/server";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    const store = await resolveRequestStore(request);
    if (!store) return Response.json({ error: "Loja não encontrada." }, { status: 404, headers: { "Cache-Control": "no-store" } });
    const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, { ...init, cache: "no-store" }) } };
    return handleCreateMember(request, {
      config: { url: process.env.NEXT_PUBLIC_SUPABASE_URL, publicKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, secretKey: process.env.SUPABASE_SECRET_KEY, storeId: store.id },
      createUserClient: (url, key, token) => createClient<Database>(url, key, { ...options, global: { ...options.global, headers: { Authorization: "Bearer " + token } } }),
      createAdminClient: (url, key) => createClient<Database>(url, key, options),
    });
  } catch { return Response.json({ error: "Não foi possível identificar a loja agora. Tente novamente em instantes." }, { status: 503, headers: { "Cache-Control": "no-store" } }); }
}
