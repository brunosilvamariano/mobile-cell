import { getPublicCatalog } from "@/lib/supabase/catalog";
import { defaultPackage, originCep, packages, services } from "@/config/shipping";
import { resolveRequestStore } from "@/lib/store/server";

export type ShippingOption = {
  id: number;
  name: string;
  company: string;
  price: number; // centavos
  days: number; // prazo em dias úteis
};

type Quote = {
  id: number;
  name: string;
  error?: string;
  price?: string;
  custom_price?: string;
  delivery_time?: number;
  custom_delivery_time?: number;
  company?: { name?: string };
};

const fail = (message: string, status: number) =>
  Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  let store;
  try { store = await resolveRequestStore(request); }
  catch { return fail("Não foi possível identificar a loja agora.", 503); }
  if (!store) return fail("Loja não encontrada.", 404);
  // The configured shipping account belongs to the existing store only.
  if (!store.isLegacy) return fail("Consulte as opções de entrega com a loja pelo WhatsApp.", 503);
  const token = process.env.MELHOR_ENVIO_TOKEN;
  if (!token) return fail("Cálculo de frete ainda não configurado.", 503);

  let body: { cep?: unknown; items?: unknown };
  try {
    body = await request.json();
  } catch {
    return fail("Pedido inválido.", 400);
  }
  const cep = String(body.cep ?? "").replace(/\D/g, "");
  if (cep.length !== 8) return fail("Informe um CEP com 8 números.", 400);
  if (!Array.isArray(body.items) || !body.items.length)
    return fail("O carrinho está vazio.", 400);

  // Preços e categorias vêm do catálogo do servidor, não do navegador.
  const catalog = await getPublicCatalog(store);
  const products = [];
  for (const item of body.items as { id?: unknown; quantity?: unknown }[]) {
    const product = catalog.find((entry) => entry.id === item?.id);
    const quantity = Number(item?.quantity);
    if (!product || !Number.isInteger(quantity) || quantity < 1 || quantity > 99)
      return fail("Não foi possível calcular o frete deste carrinho.", 400);
    const box = packages[product.category] ?? defaultPackage;
    products.push({
      id: product.id,
      ...box,
      insurance_value: (product.price ?? 0) / 100,
      quantity,
    });
  }

  const base = process.env.MELHOR_ENVIO_URL || "https://sandbox.melhorenvio.com.br";
  let quotes: Quote[];
  try {
    const response = await fetch(base + "/api/v2/me/shipment/calculate", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
        "User-Agent":
          store.name + " (" + (process.env.MELHOR_ENVIO_EMAIL || store.email || "contato@auriamobile.example") + ")",
      },
      body: JSON.stringify({
        from: { postal_code: originCep },
        to: { postal_code: cep },
        products,
        options: { receipt: false, own_hand: false },
        services,
      }),
      cache: "no-store",
    });
    if (!response.ok) {
      console.error("Melhor Envio", response.status, await response.text());
      return fail("Não foi possível calcular o frete agora. Tente novamente.", 502);
    }
    quotes = await response.json();
  } catch (error) {
    console.error("Melhor Envio", error);
    return fail("Não foi possível calcular o frete agora. Tente novamente.", 502);
  }

  const skipped = quotes
    .filter((quote) => quote.error)
    .map((quote) => quote.name + ": " + quote.error);
  if (skipped.length) console.warn("Melhor Envio sem cotação:", skipped);

  const options: ShippingOption[] = quotes
    .filter((quote) => !quote.error && (quote.custom_price ?? quote.price))
    .map((quote) => ({
      id: quote.id,
      name: quote.name,
      company: quote.company?.name ?? "Correios",
      price: Math.round(Number(quote.custom_price ?? quote.price) * 100),
      days: quote.custom_delivery_time ?? quote.delivery_time ?? 0,
    }))
    .sort((a, b) => a.price - b.price);

  if (!options.length)
    return fail("Nenhuma opção de entrega para este CEP.", 404);
  return Response.json(
    process.env.NODE_ENV === "production" ? { options } : { options, skipped },
  );
}
