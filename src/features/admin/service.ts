import { getSupabase } from "@/lib/supabase/browser";
import { withCurrentProductImages } from "@/lib/product-images";
import type { NewMemberInput } from "./member-input";
import type {
  AdminProduct,
  Entry,
  Member,
  Movement,
  OrderItem,
  Order,
} from "./types";
export async function loadAdmin() {
  const client = getSupabase();
  if (!client) throw new Error("Configure o Supabase para continuar.");
  const { data: identity, error: identityError } = await client.auth.getUser();
  if (identityError || !identity.user)
    throw new Error("Entre novamente para continuar.");
  const { data: member, error: memberError } = await client
    .from("members")
    .select("*")
    .eq("user_id", identity.user.id)
    .eq("active", true)
    .single();
  if (memberError || !member)
    throw new Error("Seu usuário ainda não tem acesso ao painel.");
  const finance = member.role !== "staff";
  const results = await Promise.all([
    finance ? client.from("products").select("*").order("name") : client.from("staff_products").select("*").order("name"),
    client.from("orders").select("*").order("created_at", { ascending: false }),
    finance
      ? client
          .from("financial_entries")
          .select("*")
          .order("occurred_on", { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    client
      .from("stock_movements")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100),
    finance
      ? client.from("members").select("*")
      : Promise.resolve({ data: [], error: null }),
  ]);
  const { data: items, error: itemError } = finance ? await client.from("order_items").select("*") : await client.from("staff_order_items").select("*");
  if (itemError) throw new Error(itemError.message);
  const failure = results.find((result) => result.error);
  if (failure?.error) throw new Error(failure.error.message);
  return {
    member: member as Member,
    items: items as OrderItem[],
    products: (results[0].data as AdminProduct[]).map(p=>({...p,...withCurrentProductImages(p)})),
    orders: results[1].data as Order[],
    entries: results[2].data as Entry[],
    movements: results[3].data as Movement[],
    members: results[4].data as Member[],
  };
}
type Functions =
  import("@/lib/supabase/database").Database["public"]["Functions"];
export async function mutate<N extends keyof Functions>(
  name: N,
  values: Functions[N]["Args"],
) {
  const client = getSupabase();
  if (!client) throw new Error("Banco ainda não configurado.");
  const { error } = await client.rpc(name, values);
  if (error) throw new Error(error.message);
}

export async function createMember(input: NewMemberInput) {
  const client = getSupabase();
  if (!client) throw new Error("Banco ainda não configurado.");
  const { data, error } = await client.auth.getSession();
  if (error || !data.session) throw new Error("Entre novamente para continuar.");
  let response: Response;
  try {
    response = await fetch("/api/admin/members", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session.access_token}` },
      body: JSON.stringify(input),
      cache: "no-store",
    });
  } catch {
    throw new Error("Não foi possível confirmar o cadastro. Confira a equipe antes de tentar novamente.");
  }
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.ok !== true)
    throw new Error(typeof result?.error === "string" ? result.error : "Não foi possível confirmar o cadastro. Confira a equipe antes de tentar novamente.");
}
