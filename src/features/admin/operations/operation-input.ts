import { parseMoneyInputCents } from "@/lib/money-input";
import { reportToday, resolveReportPeriod } from "../report-period";
import type { AdminProduct, Order, OrderItem } from "../types";

export type PurchaseLine = { key: string; product_id: string; quantity: number; unit_amount: string };
export function purchaseTotal(lines: PurchaseLine[]) {
  return lines.reduce((sum, row) => {
    const unit = parseMoneyInputCents(row.unit_amount);
    if (unit < 1 || !Number.isInteger(row.quantity) || row.quantity < 1 || row.quantity > 1000000) throw new Error("Confira as quantidades e os custos da compra.");
    const total = sum + unit * row.quantity;
    if (!Number.isSafeInteger(total) || total > 9000000000000) throw new Error("O valor total da compra está acima do limite.");
    return total;
  }, 0);
}
export function createTicketInput({ kind, requestId, storeId, partyName, contact, title, reason, date, products, purchaseLines, order, orderItems, returnQuantities }: {
  kind: "purchase" | "return"; requestId: string; storeId: string; partyName: string; contact: string; title: string; reason: string; date: string;
  products: AdminProduct[]; purchaseLines: PurchaseLine[]; order: Order | undefined; orderItems: OrderItem[]; returnQuantities: Record<string, number>;
}): Record<string, unknown> {
  if (resolveReportPeriod("custom", date, date).error || !date || date > reportToday()) throw new Error("Informe uma data válida até hoje.");
  if (reason.trim().length < 5 || reason.trim().length > 1000) throw new Error("Descreva o motivo com 5 a 1.000 caracteres.");
  if (title.trim().length > 160 || contact.length > 60) throw new Error("Confira a referência e o telefone.");
  if (kind === "purchase") {
    if (partyName.trim().length < 2 || partyName.trim().length > 160) throw new Error("Informe o nome do fornecedor.");
    if (!purchaseLines.length || purchaseLines.length > 100) throw new Error("Adicione de 1 a 100 produtos à compra.");
    if (new Set(purchaseLines.map(row => row.product_id)).size !== purchaseLines.length) throw new Error("Agrupe as quantidades do mesmo produto em uma única linha.");
    if (purchaseLines.some(row => !products.some(product => product.id === row.product_id && product.store_id === storeId))) throw new Error("Selecione produtos cadastrados nesta loja.");
    purchaseTotal(purchaseLines);
    return { request_id: requestId, kind, party_name: partyName.trim(), contact: contact.trim(), title: title.trim() || "Compra de estoque", reason: reason.trim(), occurred_on: date,
      items: purchaseLines.map(row => ({ product_id: row.product_id, quantity: row.quantity, unit_amount: parseMoneyInputCents(row.unit_amount) })) };
  }
  if (!order || order.store_id !== storeId || !["confirmed", "paid"].includes(order.status)) throw new Error("Selecione uma venda confirmada ou paga desta loja.");
  const selected = Object.entries(returnQuantities);
  if (!selected.length || selected.length > 100) throw new Error("Escolha os produtos que serão devolvidos.");
  const items = selected.map(([id, quantity]) => {
    const row = orderItems.find(item => item.id === id && item.order_id === order.id && item.store_id === storeId);
    if (!row || !Number.isInteger(quantity) || quantity < 1 || quantity > row.quantity) throw new Error("A quantidade devolvida não pode superar a quantidade vendida.");
    return { order_item_id: id, quantity };
  });
  return { request_id: requestId, kind, order_id: order.id, title: title.trim() || "Devolução de produtos", reason: reason.trim(), occurred_on: date, items };
}
