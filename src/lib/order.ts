import type { Product } from "@/data/catalog";
import type { Shipping } from "@/components/cart/ShippingQuote";
import { money } from "@/lib/format";

export type Customer = {
  name: string;
  cpf: string;
  phone: string;
  email: string;
  cep: string;
  street: string;
  number: string;
  noNumber: boolean;
  complement: string;
  district: string;
  city: string;
  state: string;
  reference: string;
};

export const emptyCustomer: Customer = {
  name: "",
  cpf: "",
  phone: "",
  email: "",
  cep: "",
  street: "",
  number: "",
  noNumber: false,
  complement: "",
  district: "",
  city: "",
  state: "",
  reference: "",
};

export const addressLines = (c: Customer) => [
  c.street + ", " + (c.noNumber ? "s/n" : c.number) + (c.complement ? " — " + c.complement : ""),
  c.district + " — " + c.city + "/" + c.state,
  "CEP " + c.cep,
];

// Texto enviado à loja pelo WhatsApp.
export function orderMessage(
  lines: Product[],
  cart: Record<string, number>,
  subtotal: number,
  shipping: Shipping | null,
  customer: Customer | null,
  storeName?: string,
) {
  const text = [
    "Olá" + (storeName ? ", " + storeName : "") + "! Gostaria de fazer este pedido:",
    "",
    ...lines.map(
      (product) =>
        cart[product.id] +
        " × " +
        product.name +
        " (" +
        product.category +
        ") — " +
        money((product.price ?? 0) * cart[product.id]),
    ),
    "",
    "Subtotal: " + money(subtotal),
  ];
  if (shipping) {
    text.push(
      shipping.arranged ? "Entrega ou retirada: a combinar com a loja. Frete sob consulta." : shipping.cep
        ? "Entrega: " + shipping.label + " — " + money(shipping.price)
        : "Entrega: retirada na loja",
      (shipping.arranged ? "*Total dos produtos: " : "*Total: ") + money(subtotal + shipping.price) + "*",
    );
  }
  if (customer) {
    text.push(
      "",
      "*Dados do cliente*",
      "Nome: " + customer.name,
      "CPF: " + customer.cpf,
      "WhatsApp: " + customer.phone,
    );
    if (customer.email) text.push("E-mail: " + customer.email);
    if (shipping?.cep) {
      text.push("", "*Endereço de entrega*", ...addressLines(customer));
      if (customer.reference) text.push("Referência: " + customer.reference);
    }
  }
  return text.join("\n");
}
