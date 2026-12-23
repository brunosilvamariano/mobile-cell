import type { AdminProduct, Order, OrderInstallment, OrderPayment, OrderPaymentPlan, PaymentMethod, ReceiptMethod } from "./types";

export const paymentMethodLabels: Record<PaymentMethod, string> = {
  cash: "Dinheiro", pix: "Pix", debit: "Débito", credit: "Cartão na loja", store_credit: "Crediário da loja",
};
export const receiptMethods: ReceiptMethod[] = ["pix", "cash", "debit", "credit"];

export function todayLocal(now = new Date()) {
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
}
function dateParts(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new Error("Informe uma data válida.");
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) throw new Error("Informe uma data válida.");
  return { year, month, day, date };
}
export function dateWithOffset(value: string, days: number) {
  const { date } = dateParts(value);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
export function monthlyDueDate(first: string, offset: number) {
  const { year, month, day } = dateParts(first);
  const target = new Date(Date.UTC(year, month - 1 + offset, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, last));
  return target.toISOString().slice(0, 10);
}
export function shortDate(value: string) {
  return value.split("-").reverse().join("/");
}
export function moneyInputCents(value: string) {
  const normalized = value.trim().replace(",", ".");
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) throw new Error("Informe o valor com até duas casas decimais.");
  const result = Math.round(Number(normalized) * 100);
  if (!Number.isSafeInteger(result) || result < 0) throw new Error("Informe um valor válido.");
  return result;
}
export function calculateOrderTotals(products: AdminProduct[], lines: { product_id: string; quantity: number }[]) {
  let cashTotal = 0, installmentTotal = 0;
  for (const line of lines) {
    const product = products.find(item => item.id === line.product_id);
    if (!product || product.price == null || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 99) throw new Error("Confira os produtos e suas quantidades.");
    cashTotal += product.price * line.quantity;
    installmentTotal += (product.installment != null ? product.installment * product.months : product.price) * line.quantity;
  }
  if (!lines.length || !Number.isSafeInteger(cashTotal) || !Number.isSafeInteger(installmentTotal) || cashTotal < 1 || installmentTotal < 1) throw new Error("Adicione os produtos para calcular o pedido.");
  return { cashTotal, installmentTotal };
}
export function buildInstallmentSchedule(total: number, plan: OrderPaymentPlan): Pick<OrderInstallment, "number" | "amount" | "due_date">[] {
  if (!Number.isSafeInteger(total) || total < 1 || total > 9000000000000) throw new Error("Confira o total do pedido.");
  if (!Object.hasOwn(paymentMethodLabels, plan.method) || !["cash", "catalog_installment"].includes(plan.pricing)) throw new Error("Confira a forma e a condição de pagamento.");
  if (plan.pricing === "catalog_installment" && plan.method !== "credit" && plan.method !== "store_credit") throw new Error("Esta condição é para pagamentos parcelados.");
  if (!Number.isInteger(plan.installment_count) || plan.installment_count < 1 || plan.installment_count > 48) throw new Error("Escolha de 1 a 48 parcelas.");
  const installment = plan.method === "credit" || plan.method === "store_credit";
  if (!installment && (plan.installment_count !== 1 || plan.down_payment !== 0)) throw new Error("Esta forma de pagamento é à vista.");
  if (!Number.isSafeInteger(plan.down_payment) || plan.down_payment < 0 || plan.down_payment >= total) throw new Error("A entrada deve ser menor que o total da venda.");
  dateParts(plan.first_due_date);
  const minimum = dateWithOffset(todayLocal(), -366), maximum = dateWithOffset(todayLocal(), 3660);
  if (plan.first_due_date < minimum || plan.first_due_date > maximum) throw new Error("Confira a data do primeiro pagamento.");
  const rows: Pick<OrderInstallment, "number" | "amount" | "due_date">[] = [];
  if (plan.down_payment > 0) {
    const due = plan.down_payment_due_date || todayLocal();
    dateParts(due);
    if (due < minimum || due > maximum) throw new Error("Confira a data da entrada.");
    rows.push({ number: 0, amount: plan.down_payment, due_date: due });
  }
  const count = plan.method === "store_credit" ? plan.installment_count : 1;
  const remaining = total - plan.down_payment;
  if (remaining < count) throw new Error("O saldo precisa permitir ao menos R$ 0,01 por parcela.");
  const amount = Math.floor(remaining / count), remainder = remaining % count;
  for (let index = 0; index < count; index++) rows.push({
    number: index + 1, amount: amount + (index < remainder ? 1 : 0), due_date: monthlyDueDate(plan.first_due_date, index),
  });
  return rows;
}
export function installmentLabel(order: Pick<Order, "payment_method" | "installment_count">, number: number) {
  if (number === 0) return "Entrada";
  if (order.payment_method === "credit") return "Cartão em " + (order.installment_count || 1) + "×";
  if (order.payment_method === "store_credit") return "Parcela " + number + "/" + (order.installment_count || 1);
  return "Pagamento à vista";
}
export function activePayment(payments: OrderPayment[], installmentId: string) {
  return payments.find(payment => payment.installment_id === installmentId && !payment.voided_at);
}
export function receivedTotal(payments: OrderPayment[], orderId: string) {
  return payments.filter(payment => payment.order_id === orderId && !payment.voided_at).reduce((sum, payment) => sum + payment.amount, 0);
}
