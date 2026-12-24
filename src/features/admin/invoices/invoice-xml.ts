import { XMLParser, XMLValidator } from "fast-xml-parser";
export const MAX_INVOICE_BYTES = 1_000_000;
export type InvoiceItem = { line: number; code: string; name: string; unit: string; quantity: string; unit_price: string; product_total: number; discount: number; freight: number; insurance: number; other: number; include_total: boolean };
export type InvoiceDocument = { key: string; number: string; series: string; issued_at: string; issued_on: string; supplier: { document: string; name: string; phone: string }; recipient: { document: string; name: string }; totals: Record<string, number>; total: number; items: InvoiceItem[] };
export type InvoiceMapping = { line: number; product_id: string; stock_quantity: number };
export type PurchaseInvoice = { store_id: string; ticket_id: string; access_key: string; document: InvoiceDocument; mappings: (InvoiceMapping & { product_name: string })[]; created_at: string; created_by: string };
type Node = Record<string, unknown>;
function node(value: unknown, field: string): Node { if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Estrutura inválida no XML: " + field + "."); return value as Node; }
function text(value: unknown, field: string, max = 500, optional = false): string {
  if (value === undefined && optional) return "";
  if (typeof value !== "string" || value.length > max || (!optional && !value.trim())) throw new Error("Confira o campo " + field + " no XML.");
  return value.trim();
}
export function invoiceCents(value: unknown, field: string, optional = false): number {
  if (value === undefined && optional) return 0;
  const raw = text(value, field, 20);
  if (!/^\d{1,11}(?:\.\d{1,2})?$/.test(raw)) throw new Error("Valor inválido no XML: " + field + ".");
  const [whole, fraction = ""] = raw.split("."), amount = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  if (amount > 9_000_000_000_000n) throw new Error("Valor acima do limite: " + field + ".");
  return Number(amount);
}
function decimal(value: unknown, field: string) { const raw = text(value, field, 30); if (!/^\d{1,11}(?:\.\d{1,10})?$/.test(raw)) throw new Error("Decimal inválido: " + field + "."); return raw; }
export function parseInvoiceXml(xml: string): InvoiceDocument {
  if (!xml.trim() || new TextEncoder().encode(xml).byteLength > MAX_INVOICE_BYTES) throw new Error("Escolha um XML da NF-e de até 1 MB.");
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("O XML contém declarações não permitidas. Use o arquivo original da NF-e.");
  if (XMLValidator.validate(xml) !== true) throw new Error("O arquivo não é um XML bem formado.");
  const parser = new XMLParser({ ignoreAttributes: false, removeNSPrefix: true, parseTagValue: false, parseAttributeValue: false, processEntities: true, maxNestedTags: 40, trimValues: true, ignoreDeclaration: true });
  const root = node(parser.parse(xml), "documento");
  const container = root.nfeProc ? node(root.nfeProc, "nfeProc") : root;
  const nfe = node(container.NFe, "NFe"), info = node(nfe.infNFe, "infNFe"), ide = node(info.ide, "ide");
  if (info["@_versao"] !== "4.00" || ide.mod !== "55" || ide.tpNF !== "1" || ide.finNFe !== "1") throw new Error("Importe uma NF-e modelo 55, versão 4.00, de saída normal do fornecedor. Outros documentos precisam de registro manual.");
  const identifier = text(info["@_Id"], "chave", 47);
  if (!/^NFe\d{44}$/.test(identifier)) throw new Error("A chave da NF-e deve ter 44 dígitos.");
  const key = identifier.slice(3), number = text(ide.nNF, "número", 9), series = text(ide.serie, "série", 3);
  if (!/^\d+$/.test(number) || !/^\d+$/.test(series) || key.slice(20,22) !== "55" || Number(key.slice(22,25)) !== Number(series) || Number(key.slice(25,34)) !== Number(number)) throw new Error("A identificação da nota não corresponde à chave informada no XML.");
  const issued_at = text(ide.dhEmi, "emissão", 40), issued_on = issued_at.slice(0,10);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:[+-]\d{2}:\d{2}|Z)$/.test(issued_at) || !Number.isFinite(new Date(issued_at).getTime()) || new Date(issued_on + "T12:00:00Z").toISOString().slice(0,10) !== issued_on) throw new Error("Data de emissão inválida.");
  const emit = node(info.emit, "emitente"), dest = node(info.dest, "destinatário");
  const supplier = { document: text(emit.CNPJ ?? emit.CPF, "documento do fornecedor", 14), name: text(emit.xNome, "fornecedor", 160), phone: emit.enderEmit ? text(node(emit.enderEmit,"endereço").fone, "telefone", 30, true) : "" };
  const recipient = { document: text(dest.CNPJ ?? dest.CPF, "documento do destinatário", 14), name: text(dest.xNome, "destinatário", 160) };
  if (!/^(?:\d{11}|\d{14})$/.test(supplier.document) || !/^(?:\d{11}|\d{14})$/.test(recipient.document) || key.slice(6,20) !== supplier.document.padStart(14,"0")) throw new Error("Documentos do fornecedor ou destinatário inconsistentes.");
  const totalNode = node(info.total, "total"), totalValues = node(totalNode.ICMSTot, "ICMSTot"), totals: Record<string,number> = {};
  for (const [name, value] of Object.entries(totalValues)) if (/^v[A-Za-z0-9]{1,30}$/.test(name)) totals[name] = invoiceCents(value, name);
  if (totalNode.vNFTot !== undefined) totals.vNFTot = invoiceCents(totalNode.vNFTot, "vNFTot");
  if (totals.vNF === undefined || totals.vProd === undefined) throw new Error("O XML precisa informar o total dos produtos e da nota.");
  const total = totals.vNFTot ?? totals.vNF;
  if (total < 1) throw new Error("O total da compra deve ser maior que zero.");
  const details = Array.isArray(info.det) ? info.det : [info.det];
  if (!details.length || details.length > 100) throw new Error("Importe uma nota com 1 a 100 itens.");
  const items = details.map(raw => {
    const detail = node(raw,"det"), p = node(detail.prod,"produto");
    const lineText = text(detail["@_nItem"], "nItem", 4), line = Number(lineText);
    if (!/^\d+$/.test(lineText) || line < 1 || line > 9999 || !["0","1"].includes(String(p.indTot))) throw new Error("Identificação ou totalização inválida em um item.");
    const quantity = decimal(p.qCom,"quantidade"), unit_price = decimal(p.vUnCom,"valor unitário");
    if (!/[1-9]/.test(quantity)) throw new Error("A quantidade do item deve ser maior que zero.");
    return { line, code: text(p.cProd,"código",60), name: text(p.xProd,"descrição",500), unit: text(p.uCom,"unidade",10), quantity, unit_price, product_total: invoiceCents(p.vProd,"total do item"), discount: invoiceCents(p.vDesc,"desconto",true), freight: invoiceCents(p.vFrete,"frete",true), insurance: invoiceCents(p.vSeg,"seguro",true), other: invoiceCents(p.vOutro,"outros",true), include_total: p.indTot === "1" };
  });
  if (new Set(items.map(item => item.line)).size !== items.length) throw new Error("O XML repete a numeração de um item.");
  if (items.filter(item => item.include_total).reduce((sum,item) => sum + item.product_total,0) !== totals.vProd) throw new Error("A soma dos itens não confere com o total de produtos do XML.");
  return { key, number, series, issued_at, issued_on, supplier, recipient, totals, total, items };
}
export function suggestedStockQuantity(item: InvoiceItem): string {
  if (!/^(un|und|unid|unidade|pc|pç|peca|peça)$/i.test(item.unit)) return "";
  const [whole, fraction = ""] = item.quantity.split(".");
  return !/[1-9]/.test(fraction) && Number(whole) > 0 && Number(whole) <= 1000000 ? String(Number(whole)) : "";
}
export const invoiceTotalLabels: Record<string,string> = { vProd:"Produtos (bruto)", vDesc:"Descontos", vFrete:"Frete", vSeg:"Seguro", vOutro:"Outras despesas", vBC:"Base de ICMS informada", vICMS:"ICMS informado", vBCST:"Base de ICMS-ST informada", vPIS:"PIS informado", vCOFINS:"COFINS informado", vTotTrib:"Tributos aproximados informados", vFCP:"FCP informado", vIPI:"IPI informado", vST:"ICMS-ST informado", vFCPST:"FCP-ST informado", vII:"II informado", vIPIDevol:"IPI devolvido informado", vICMSDeson:"ICMS desonerado informado", vNF:"Total vNF do XML", vNFTot:"Total vNFTot do XML" };
export function invoiceAmounts(invoice: InvoiceDocument): [string,number][] {
  const order = ["vProd","vDesc","vFrete","vSeg","vOutro","vIPI","vST","vFCPST","vII","vIPIDevol","vICMSDeson"];
  const rank = (name: string) => name === "vNF" ? 1000 : name === "vNFTot" ? 1001 : order.includes(name) ? order.indexOf(name) : 100;
  return Object.entries(invoice.totals).filter(([name,value]) => name === "vProd" || name === "vNF" || name === "vNFTot" || value !== 0).sort(([a],[b]) => rank(a)-rank(b) || a.localeCompare(b)).map(([name,value]) => [invoiceTotalLabels[name] ?? name + " informado", value]);
}
