import type { OperationAction, OperationTicket, OperationTicketDetail, OperationTicketItem } from "./types";

const actionLabels: Record<OperationAction, string> = {
  receive_stock: "Registrar entrada no estoque", pay_purchase: "Registrar pagamento da compra",
  close: "Concluir atendimento", cancel: "Cancelar protocolo",
};
export function ticketActionLabel(action: OperationAction, ticket: OperationTicket) {
  return action === "receive_stock" && ticket.kind === "return" ? "Registrar retorno ao estoque" : actionLabels[action];
}
export function availableTicketActions(ticket: OperationTicket, items: OperationTicketItem[], manager: boolean): OperationAction[] {
  if (!manager || ticket.status !== "open" || !["purchase", "return"].includes(ticket.kind)) return [];
  const actions: OperationAction[] = [];
  if (!ticket.received_at && items.length) actions.push("receive_stock");
  if (ticket.kind === "purchase" && !ticket.paid_on) actions.push("pay_purchase");
  if (ticket.kind === "return") actions.push("close");
  if (!ticket.received_at && !ticket.paid_on) actions.push("cancel");
  return actions;
}
export function ticketEventLabel(action: string) {
  const labels: Record<string, string> = {
    created: "Protocolo aberto", opened: "Protocolo aberto", create: "Protocolo aberto", correct_products: "Produtos corrigidos e estoque transferido",
    legacy: "Registro anterior identificado", imported: "Registro anterior identificado", backfill: "Registro anterior identificado",
    receive_stock: "Entrada de estoque registrada", stock_received: "Entrada de estoque registrada",
    pay_purchase: "Pagamento da compra registrado", purchase_paid: "Pagamento da compra registrado",
    close: "Atendimento concluído", resolved: "Atendimento concluído", closed: "Atendimento concluído",
    cancel: "Protocolo cancelado", cancelled: "Cancelamento registrado",
    sale: "Venda registrada", cancellation: "Cancelamento registrado", refund: "Estorno / reembolso registrado",
  };
  return labels[action] || "Atendimento atualizado";
}
export function ticketDate(value: string | null | undefined) {
  if (!value) return "Não registrado";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match) {
    const date = new Date(value + "T12:00:00Z");
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? match[3] + "/" + match[2] + "/" + match[1] : "Data indisponível";
  }
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "Data indisponível";
}
export function ticketTime(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "Data indisponível";
}
export function assertTicketScope(detail: OperationTicketDetail, storeId: string, id: string) {
  if (!detail || detail.ticket?.id !== id || detail.ticket.store_id !== storeId || !Array.isArray(detail.items) || !Array.isArray(detail.events)
    || detail.items.some(item => item.store_id !== storeId || item.ticket_id !== id)
    || detail.events.some(event => event.store_id !== storeId || event.ticket_id !== id)) {
    throw new Error("Não foi possível conferir os dados deste protocolo. Atualize para tentar novamente.");
  }
  if (detail.invoice && (detail.invoice.store_id !== storeId || detail.invoice.ticket_id !== id || detail.ticket.kind !== "purchase" || detail.invoice.access_key !== detail.invoice.document?.key || detail.invoice.document.total !== detail.ticket.amount || !Array.isArray(detail.invoice.document.items) || !Array.isArray(detail.invoice.mappings))) throw new Error("Não foi possível conferir o documento de compra desta loja.");
}
