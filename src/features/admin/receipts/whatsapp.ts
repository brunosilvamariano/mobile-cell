import { paymentMethodLabels, receiptDate, receiptMoney, receiptPaymentLabel, type ReceiptData } from "./receipt-data";
import { formatPhone } from "../../../lib/br";

/** Explicit BR DDD + landline/mobile only. Local numbers never receive an invented DDD. */
export function whatsappNumber(contact: string): string | null {
  if (!contact.trim() || /[^\d\s()+.-]/.test(contact)) return null;
  let number = contact.replace(/\D/g, "");
  const explicitlyInternational = contact.trim().startsWith("+");
  if (explicitlyInternational && !number.startsWith("55")) return null;
  if ((number.length === 12 || number.length === 13) && number.startsWith("55")) number = number.slice(2);
  if (!/^[1-9]\d(?:[2-5]\d{7}|9\d{8})$/.test(number)) return null;
  const validDdds = new Set("11 12 13 14 15 16 17 18 19 21 22 24 27 28 31 32 33 34 35 37 38 41 42 43 44 45 46 47 48 49 51 53 54 55 61 62 63 64 65 66 67 68 69 71 73 74 75 77 79 81 82 83 84 85 86 87 88 89 91 92 93 94 95 96 97 98 99".split(" "));
  return validDdds.has(number.slice(0, 2)) ? "55" + number : null;
}

export function whatsappUrl(contact: string, message = ""): string | null {
  const number = whatsappNumber(contact);
  return number ? "https://wa.me/" + number + (message ? "?text=" + encodeURIComponent(message) : "") : null;
}

/** Present saved BR contacts consistently while retaining unrecognized legacy text. */
export function displayCustomerPhone(contact: string): string {
  const number = whatsappNumber(contact);
  return number ? formatPhone(number.slice(2)) : contact;
}

export function receiptWhatsAppMessage(receipt: ReceiptData, voided = false) {
  if (voided) return "Olá, " + receipt.order.customer + ". O recibo " + receipt.receipt_number + " da " + receipt.store.name + " foi estornado. Fale conosco para conferir o atendimento.";
  return [
    "Olá, " + receipt.order.customer + "!",
    receipt.store.name + " · Recibo " + receipt.receipt_number,
    receiptPaymentLabel(receipt) + ": " + receiptMoney(receipt.payment.amount),
    "Recebido em " + receiptDate(receipt.payment.paid_on) + " · " + paymentMethodLabels[receipt.payment.method],
    "Pedido #" + receipt.order.id.slice(0, 8),
    "Recebido por: " + receipt.payment.receiver_name,
    "Saldo do pedido na emissão: " + receiptMoney(receipt.balance),
    receipt.message || "Obrigado por nos escolher!",
  ].join("\n");
}
