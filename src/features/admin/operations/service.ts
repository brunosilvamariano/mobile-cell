import { getSupabase } from "@/lib/supabase/browser";
import { mutate } from "../service";
import type { FinanceReport, OperationAction, OperationReport, OperationTicketDetail } from "./types";

type Filters = { from: string | null; to: string | null; kind?: string; status?: string; search?: string; offset?: number; limit?: number };
function clientFor(storeId: string) {
  const client = getSupabase(storeId);
  if (!client) throw new Error("Banco não configurado para esta loja.");
  return client;
}
export async function loadOperationReport(storeId: string, filters: Filters): Promise<OperationReport> {
  const { data, error } = await clientFor(storeId).rpc("tenant_operation_report", { p_store_id: storeId, p_from: filters.from, p_to: filters.to, p_kind: filters.kind === "all" ? null : filters.kind ?? null, p_status: filters.status === "all" ? null : filters.status ?? null, p_search: filters.search ?? "", p_offset: filters.offset ?? 0, p_limit: filters.limit ?? 50 });
  if (error || !data) throw new Error(error?.message || "Não foi possível consultar os protocolos.");
  if (!Number.isSafeInteger(data.count) || !Array.isArray(data.tickets) || data.tickets.some(ticket => ticket.store_id !== storeId)) throw new Error("Não foi possível validar os protocolos desta loja.");
  return data;
}
export async function loadFinanceReport(storeId: string, filters: Filters): Promise<FinanceReport> {
  const { data, error } = await clientFor(storeId).rpc("tenant_finance_report", { p_store_id: storeId, p_from: filters.from, p_to: filters.to, p_kind: filters.kind === "all" ? null : filters.kind ?? null, p_search: filters.search ?? "", p_offset: filters.offset ?? 0, p_limit: filters.limit ?? 50 });
  if (error || !data) throw new Error(error?.message || "Não foi possível consultar os lançamentos.");
  if (![data.count, data.income, data.expense].every(value => Number.isSafeInteger(value) && value >= 0) || !Array.isArray(data.entries) || data.entries.some(entry => entry.store_id !== storeId || !Number.isSafeInteger(entry.amount))) throw new Error("Não foi possível validar os totais financeiros deste filtro.");
  return data;
}
export async function loadOperationTicket(storeId: string, id: string): Promise<OperationTicketDetail> {
  const { data, error } = await clientFor(storeId).rpc("tenant_operation_ticket_detail", { p_store_id: storeId, p_id: id });
  if (error || !data || data.ticket?.store_id !== storeId || data.ticket.id !== id) throw new Error(error?.message || "O protocolo não está disponível para seu acesso nesta loja.");
  if (!Array.isArray(data.items) || !Array.isArray(data.events) || [...data.items, ...data.events].some(row => row.store_id !== storeId || row.ticket_id !== id)) throw new Error("Os dados deste protocolo estão incompletos. Tente atualizar.");
  if (data.invoice && (data.invoice.store_id !== storeId || data.invoice.ticket_id !== id || data.ticket.kind !== "purchase" || data.invoice.document.total !== data.ticket.amount)) throw new Error("Não foi possível conferir o documento desta compra.");
  return data;
}
export async function processOperationTicket(storeId: string, id: string, action: OperationAction, note: string, date: string): Promise<void> {
  await mutate(storeId, "process_operation_ticket", { p_id: id, p_action: action, p_note: note, p_date: date });
}
export async function createOperationTicket(storeId: string, ticket: Record<string, unknown>): Promise<string> {
  const result = await mutate(storeId, "create_operation_ticket", { p_ticket: ticket });
  if (typeof result !== "string" || !result) throw new Error("Não foi possível confirmar o protocolo. Confira a lista antes de tentar novamente.");
  return result;
}
