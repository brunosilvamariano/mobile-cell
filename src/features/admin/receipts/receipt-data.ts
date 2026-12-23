export const paymentMethodLabels = {
  cash: "Dinheiro",
  pix: "Pix",
  debit: "Cartão de débito",
  credit: "Cartão de crédito",
  store_credit: "Crediário da loja",
} as const;

export type ReceiptMethod = keyof typeof paymentMethodLabels;
export type ReceiptData = {
  version: 1;
  receipt_number: string;
  issued_at: string;
  store: { name: string; logo_path: string | null; phone: string; email: string; address: string; city: string };
  order: { id: string; customer: string; contact: string; seller_name: string; total: number; cash_total: number; payment_method: ReceiptMethod; installment_count: number; down_payment: number; created_at: string };
  items: { name: string; quantity: number; unit_price: number }[];
  payment: { id: string; installment_number: number; amount: number; paid_on: string; due_date: string; method: ReceiptMethod; receiver_name: string };
  paid_total: number;
  balance: number;
  message: string;
};

const object = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown, max = 2000): value is string => typeof value === "string" && value.length <= max;
const named = (value: unknown, max = 2000): value is string => text(value, max) && value.trim().length > 0;
const cents = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;
const method = (value: unknown): value is ReceiptMethod => typeof value === "string" && Object.hasOwn(paymentMethodLabels, value);
export function validReceiptDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T12:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
const timestamp = (value: unknown): value is string => typeof value === "string" && value.length <= 80 && /T/.test(value) && Number.isFinite(Date.parse(value));

/** Read only the immutable, public-facing receipt fields. Internal DTO fields are never copied. */
export function normalizeReceipt(raw: unknown): ReceiptData | null {
  if (!object(raw) || raw.version !== 1 || !named(raw.receipt_number, 100) || !timestamp(raw.issued_at)) return null;
  const s = raw.store, o = raw.order, p = raw.payment;
  if (!object(s) || !object(o) || !object(p) || !Array.isArray(raw.items) || raw.items.length < 1 || raw.items.length > 100) return null;
  if (!named(s.name, 160) || !(s.logo_path === null || text(s.logo_path, 2048)) || ![s.phone, s.email, s.address, s.city].every(value => text(value))) return null;
  if (!named(o.id, 100) || !named(o.customer, 160) || !text(o.contact, 160) || !text(o.seller_name, 200) || ![o.total, o.cash_total, o.down_payment].every(cents) || !method(o.payment_method) || !Number.isInteger(o.installment_count) || Number(o.installment_count) < 1 || Number(o.installment_count) > 48 || !timestamp(o.created_at)) return null;
  if (!named(p.id, 100) || !Number.isInteger(p.installment_number) || Number(p.installment_number) < 0 || Number(p.installment_number) > 48 || !cents(p.amount) || p.amount === 0 || !validReceiptDate(p.paid_on) || !validReceiptDate(p.due_date) || !method(p.method) || !named(p.receiver_name, 200)) return null;
  if (!cents(raw.paid_total) || !cents(raw.balance) || raw.paid_total < p.amount || raw.paid_total + raw.balance !== o.total || Number(o.down_payment) > Number(o.total) || !text(raw.message, 600)) return null;
  const items: ReceiptData["items"] = [];
  for (const item of raw.items) {
    if (!object(item) || !named(item.name, 160) || !Number.isInteger(item.quantity) || Number(item.quantity) < 1 || Number(item.quantity) > 99 || !cents(item.unit_price)) return null;
    items.push({ name: item.name, quantity: item.quantity as number, unit_price: item.unit_price });
  }
  if (items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0) !== o.total) return null;
  return {
    version: 1, receipt_number: raw.receipt_number, issued_at: raw.issued_at,
    store: { name: s.name, logo_path: s.logo_path as string | null, phone: s.phone as string, email: s.email as string, address: s.address as string, city: s.city as string },
    order: { id: o.id, customer: o.customer, contact: o.contact as string, seller_name: o.seller_name as string, total: o.total as number, cash_total: o.cash_total as number, payment_method: o.payment_method, installment_count: o.installment_count as number, down_payment: o.down_payment as number, created_at: o.created_at },
    payment: { id: p.id, installment_number: p.installment_number as number, amount: p.amount, paid_on: p.paid_on, due_date: p.due_date, method: p.method, receiver_name: p.receiver_name },
    items, paid_total: raw.paid_total, balance: raw.balance, message: raw.message,
  };
}

export const receiptDate = (value: string) => validReceiptDate(value) ? value.split("-").reverse().join("/") : "—";
export const receiptMoney = (value: number) => (value / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export function receiptPaymentLabel(receipt: ReceiptData) {
  if (receipt.payment.installment_number === 0) return "Entrada";
  if (receipt.order.payment_method === "store_credit") return "Parcela " + receipt.payment.installment_number + " de " + receipt.order.installment_count;
  return receipt.order.payment_method === "credit" ? "Pagamento no cartão · " + receipt.order.installment_count + "×" : "Pagamento da compra";
}
export function receiptFilename(receipt: ReceiptData, voided = false) {
  return "recibo-" + receipt.receipt_number.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 90) + (voided ? "-estornado" : "") + ".pdf";
}
