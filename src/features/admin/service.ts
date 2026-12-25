import { getSupabase } from "@/lib/supabase/browser";
import { withCurrentProductImages } from "@/lib/product-images";
import type { NewMemberInput } from "./member-input";
import type { AdminProduct, Entry, Member, Movement, OrderItem, Order, OrderInstallment, OrderPayment } from "./types";
import type { Database } from "@/lib/supabase/database";
export async function loadAdmin(storeId: string) {
  const client = getSupabase(storeId);
  if (!client) throw new Error("Configure o Supabase para continuar.");
  const { data: identity, error: identityError } = await client.auth.getUser();
  if (identityError || !identity.user) throw new Error("Entre novamente para continuar.");
  const [membership, effective] = await Promise.all([
    client.from("store_memberships").select("*").eq("store_id", storeId).eq("user_id", identity.user.id).eq("active", true).single(),
    client.rpc("store_role", { p_store_id: storeId }),
  ]);
  const member = membership.data;
  if (membership.error || effective.error || !member || !["superadmin", "owner", "staff"].includes(effective.data || "") || effective.data !== member.role) throw new Error("Seu usuário não tem acesso ativo ao painel desta loja.");
  const finance = member.role !== "staff";
  const results = await Promise.all([
    finance ? client.from("tenant_products").select("*").eq("store_id", storeId).order("name") : client.from("tenant_staff_products").select("*").eq("store_id", storeId).order("name"),
    client.from("tenant_orders").select("*").eq("store_id", storeId).order("created_at", { ascending: false }),
    finance ? client.from("tenant_financial_entries").select("*").eq("store_id", storeId).order("occurred_on", { ascending: false }) : Promise.resolve({ data: [], error: null }),
    client.from("tenant_stock_movements").select("*").eq("store_id", storeId).order("created_at", { ascending: false }).limit(100),
    finance ? client.from("store_memberships").select("*").eq("store_id", storeId) : Promise.resolve({ data: [], error: null }),
    finance ? client.from("tenant_order_items").select("*").eq("store_id", storeId) : client.from("tenant_staff_order_items").select("*").eq("store_id", storeId),
    client.from("tenant_order_installments").select("*").eq("store_id", storeId).order("due_date"),
    client.from("tenant_order_payments").select("id,store_id,order_id,installment_id,amount,paid_on,method,receiver_name,receipt_number,created_at,voided_at,void_reason").eq("store_id", storeId).order("created_at"),
  ]);
  const failure = results.find(result => result.error); if (failure?.error) throw new Error(failure.error.message);
  const confirmed = await client.rpc("store_role", { p_store_id: storeId });
  if (confirmed.error || confirmed.data !== member.role) throw new Error("Seu acesso à loja mudou. Entre novamente para continuar.");
  return { member: member as Member, products: (results[0].data as AdminProduct[]).map(p=>({...p,...withCurrentProductImages(p)})), orders: results[1].data as Order[], entries: results[2].data as Entry[], movements: results[3].data as Movement[], members: results[4].data as Member[], items: results[5].data as OrderItem[], installments: results[6].data as OrderInstallment[], payments: results[7].data as OrderPayment[] };
}

type Functions = Database["public"]["Functions"];
const mutationNames = { correct_purchase_products: "tenant_correct_purchase_products", import_purchase_invoice: "tenant_import_purchase_invoice", configure_member: "tenant_configure_member", save_branding: "tenant_save_branding", save_storefront: "tenant_save_storefront", save_pix_settings: "tenant_save_pix_settings", save_product: "tenant_save_product", save_product_versions: "tenant_save_product_versions", adjust_stock: "tenant_adjust_stock", create_order: "tenant_create_order", create_order_v2: "tenant_create_order_v2", receive_installment: "tenant_receive_installment", void_order_payment: "tenant_void_order_payment", transition_order: "tenant_transition_order", cancel_order: "tenant_cancel_order", create_operation_ticket: "tenant_create_operation_ticket", process_operation_ticket: "tenant_process_operation_ticket", add_financial_entry: "tenant_add_financial_entry", set_member: "tenant_set_member" } as const;
export type AdminMutation = keyof typeof mutationNames;
export type MutationArgs = { [N in AdminMutation]: Omit<Functions[(typeof mutationNames)[N]]["Args"], "p_store_id"> };
export async function mutate<N extends AdminMutation>(storeId: string, name: N, values: MutationArgs[N]) {
  const client = getSupabase(storeId); if (!client) throw new Error("Banco ainda não configurado.");
  const clean = { ...values } as Record<string, unknown>;
  delete clean.store_id; delete clean.p_store_id;
  if (clean.p_product && typeof clean.p_product === "object" && !Array.isArray(clean.p_product)) { const product = { ...clean.p_product } as Record<string, unknown>; delete product.store_id; delete product.p_store_id; clean.p_product = product; }
  const { data, error } = await client.rpc(mutationNames[name], { ...clean, p_store_id: storeId } as never);
  if (error) throw new Error(error.message);
  return data;
}
export async function createMember(storeId: string, input: NewMemberInput) {
  const client = getSupabase(storeId); if (!client) throw new Error("Banco ainda não configurado.");
  const { data, error } = await client.auth.getSession(); if (error || !data.session) throw new Error("Entre novamente para continuar.");
  let response: Response;
  try { response = await fetch("/api/admin/members", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + data.session.access_token }, body: JSON.stringify(input), cache: "no-store" }); }
  catch { throw new Error("Não foi possível confirmar o cadastro. Confira a equipe antes de tentar novamente."); }
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.ok !== true) throw new Error(typeof result?.error === "string" ? result.error : "Não foi possível confirmar o cadastro. Confira a equipe antes de tentar novamente.");
}
