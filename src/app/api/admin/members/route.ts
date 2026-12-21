import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database";
import { handleCreateMember } from "@/features/admin/create-member.server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
  return handleCreateMember(request, {
    config: {
      url: process.env.NEXT_PUBLIC_SUPABASE_URL,
      publicKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      secretKey: process.env.SUPABASE_SECRET_KEY,
    },
    createUserClient: (url, key, token) => createClient<Database>(url, key, {
      ...options, global: { headers: { Authorization: `Bearer ${token}` } },
    }),
    createAdminClient: (url, key) => createClient<Database>(url, key, options),
  });
}
