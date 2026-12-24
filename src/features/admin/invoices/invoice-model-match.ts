type Identity = { model: string; label: string; generation: string | null; size: string | null; ambiguous: boolean; accessory: boolean };
export type InvoiceModelCheck = { status: "pending" | "match" | "mismatch" | "unknown"; message: string };
const normalized = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[·_–—-]/g," ").replace(/([a-z])(\d)/g,"$1 $2").replace(/(\d)([a-z])/g,"$1 $2").replace(/\s+/g," ").trim();
function identify(value: string): Identity {
  const text = normalized(value), models: { model: string; label: string; generation: string | null }[] = [];
  const accessory = /^(?:kit\s+)?(?:capa|capinha|case|pelicula|carregador|cabo|fonte|pulseira)\b/.test(text);
  for (const match of text.matchAll(/\biphone\s*(\d{1,2})\s*(?:(pro)\s*(max)?|(plus)|(mini)|(air)|(e))?(?![a-z0-9])/g)) {
    const suffix = match[2] ? match[3] ? " Pro Max" : " Pro" : match[4] ? " Plus" : match[5] ? " mini" : match[6] ? " Air" : match[7] ? "e" : "";
    const label = "iPhone " + Number(match[1]) + suffix;
    models.push({ model: normalized(label), label, generation: null });
  }
  for (const match of text.matchAll(/\b(?:apple\s*)?watch\s*(?:(series)\s*(\d{1,2})|(ultra)(?:\s*(\d{1,2}))?|(se)(?:\s*\(?([123])(?:nd|rd|st|a)?(?:\s*(?:generation|geracao|gen))?\)?)?)(?![a-z0-9])/g)) {
    const family = match[1] ? "Series" : match[3] ? "Ultra" : "SE", generation = match[2] ?? match[4] ?? match[6] ?? null;
    models.push({ model: "apple watch " + family.toLowerCase(), label: "Apple Watch " + family + (generation ? " " + generation : ""), generation });
  }
  const unique = [...new Map(models.map(model => [model.model + ":" + model.generation,model])).values()];
  const sizes = [...new Set([...text.matchAll(/\b(32|64|128|256|512|1024|2048)\s*(?:gb|g)\b|\b([12])\s*tb\b|\b(38|40|41|42|44|45|46|49)\s*mm\b/g)].map(match => match[3] ? match[3] + " mm" : String(match[2] ? Number(match[2]) * 1024 : Number(match[1])) + " GB"))];
  return { model: unique[0]?.model ?? "", label: unique[0]?.label ?? "", generation: unique[0]?.generation ?? null, size: sizes.length === 1 ? sizes[0] : null, ambiguous: unique.length > 1 || sizes.length > 1, accessory };
}
export function checkInvoiceModel(description: string, productName?: string): InvoiceModelCheck {
  if (!productName) return { status:"pending",message:"Selecione o produto correspondente ao item da nota." };
  const source = identify(description), target = identify(productName);
  if (source.ambiguous || target.ambiguous) return { status:"unknown",message:"A descrição contém mais de um modelo ou capacidade. Confira o item manualmente." };
  if (source.accessory !== target.accessory && (source.model || target.model)) return { status:"mismatch",message:"A descrição indica um acessório em um dos lados e um aparelho no outro. Escolha o produto correspondente." };
  if (source.model && target.model && source.model !== target.model) return { status:"mismatch",message:"Modelo diferente: a nota indica " + source.label + " e o produto escolhido é " + target.label + ". Corrija a seleção." };
  if (source.model && target.model && source.generation && target.generation && source.generation !== target.generation) return { status:"mismatch",message:"Geração diferente: a nota indica " + source.label + " e o produto escolhido é " + target.label + ". Corrija a seleção." };
  if (source.size && target.size && source.size !== target.size) return { status:"mismatch",message:"Capacidade ou tamanho diferente: a nota informa " + source.size + " e o produto escolhido informa " + target.size + ". Corrija a seleção." };
  if (!source.model || !target.model || source.accessory || target.accessory) return { status:"unknown",message:"Não foi possível reconhecer o modelo com segurança nas duas descrições. Compare os nomes e confirme manualmente." };
  if (source.model.startsWith("apple watch") && (!source.generation || !target.generation)) return { status:"unknown",message:"A geração do Apple Watch não está clara em uma das descrições. Confira manualmente." };
  if (!source.size || !target.size) return { status:"unknown",message:"A capacidade ou o tamanho não está claro em uma das descrições. Confira a versão manualmente." };
  return { status:"match",message:"Modelo e capacidade ou tamanho correspondem à descrição da nota." };
}
export function invoiceReviewKey(description: string, product: { id: string; name: string; category: string } | undefined): string {
  return product ? JSON.stringify([description,product.id,product.name,product.category]) : "";
}
export function invoiceBindingAllowed(description: string, product: { id: string; name: string; category: string } | undefined, reviewed: string | undefined) {
  const check = checkInvoiceModel(description,product?.name);
  return check.status === "match" || check.status === "unknown" && !!product && reviewed === invoiceReviewKey(description,product);
}
