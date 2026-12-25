import type { Entry } from "../types";
import type { PurchaseInvoice } from "../invoices/invoice-xml";

export type OperationKind = "purchase" | "sale" | "cancellation" | "refund" | "return";
export type OperationStatus = "open" | "resolved" | "cancelled";
export type OperationAction = "receive_stock" | "pay_purchase" | "close" | "cancel";
export type OperationTicket = {
  id: string; store_id: string; number: string; kind: OperationKind; status: OperationStatus;
  order_id: string | null; payment_id: string | null; party_name: string; contact: string;
  title: string; reason: string; amount: number; occurred_on: string;
  created_by: string | null; actor_name: string; created_at: string;
  received_at: string | null; received_by: string | null; paid_on: string | null;
  financial_entry_id: string | null; legacy: boolean; request_id: string | null; resolution?: string; products_revision?: number;
};
export type OperationTicketItem = {
  id: string; store_id: string; ticket_id: string; product_id: string | null;
  order_item_id: string | null; name: string; quantity: number; unit_amount: number;
};
export type OperationTicketEvent = {
  id: string; store_id: string; ticket_id: string; actor_id: string | null;
  actor_name: string; action: string; note: string; created_at: string;
};
export type OperationTicketDetail = { ticket: OperationTicket; items: OperationTicketItem[]; events: OperationTicketEvent[]; invoice?: PurchaseInvoice | null };
export type OperationReport = { count: number; counts: Record<OperationKind | "open", number>; tickets: OperationTicket[] };
export type FinanceEntryRow = Entry & { ticket_id?: string | null; ticket_number?: string | null; payment_id?: string | null };
export type FinanceReport = { count: number; income: number; expense: number; entries: FinanceEntryRow[] };
export const operationKindLabels: Record<OperationKind, string> = { purchase: "Compra de estoque", sale: "Venda", cancellation: "Cancelamento", refund: "Estorno / reembolso", return: "Devolução" };
export const operationStatusLabels: Record<OperationStatus, string> = { open: "Em andamento", resolved: "Concluído", cancelled: "Cancelado" };
