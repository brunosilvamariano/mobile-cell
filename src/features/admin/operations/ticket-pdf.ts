import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { operationKindLabels, operationStatusLabels, type OperationTicket, type OperationTicketDetail } from "./types";
import { assertTicketScope, ticketDate, ticketEventLabel, ticketTime } from "./ticket-presentation";
import { invoiceAmounts } from "../invoices/invoice-xml";

export type TicketPdfStore = { id: string; name: string; phone?: string; email?: string; address?: string; city?: string };
const maximumMoney = 9000000000000;
const pageWidth = 595.28, pageHeight = 841.89, margin = 46, contentWidth = pageWidth - margin * 2;
const ink = rgb(.09, .13, .20), muted = rgb(.32, .38, .46), line = rgb(.85, .89, .93), cobalt = rgb(.10, .29, .86), ice = rgb(.95, .97, .99);

export function ticketPdfFilename(ticket: Pick<OperationTicket, "number">) {
  return "protocolo-" + ticket.number.replace(/[^a-zA-Z0-9-]/g, "").slice(0, 50) + ".pdf";
}
function validString(value: unknown, max: number, empty = false): value is string {
  return typeof value === "string" && value.length <= max && (empty || value.trim().length > 0);
}
function validMoney(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= maximumMoney;
}
function validate(detail: OperationTicketDetail, store: TicketPdfStore) {
  if (!detail?.ticket || !validString(store?.id, 80) || !validString(store.name, 160)) throw new Error("Confira a identificação da loja e do protocolo.");
  assertTicketScope(detail, store.id, detail.ticket.id);
  const ticket = detail.ticket;
  if (!Object.hasOwn(operationKindLabels, ticket.kind) || !Object.hasOwn(operationStatusLabels, ticket.status)
    || !/^(CMP|VEN|CAN|REE|DEV)-\d{6}-\d{6,10}$/.test(ticket.number)
    || !validMoney(ticket.amount) || !validString(ticket.party_name, 200, true) || !validString(ticket.actor_name, 200)
    || !validString(ticket.title, 250, true) || !validString(ticket.reason, 4000, true) || !validString(ticket.contact, 160, true)
    || ticketDate(ticket.occurred_on) === "Data indisponível" || !/^\d{4}-\d{2}-\d{2}$/.test(ticket.occurred_on)
    || !Number.isFinite(new Date(ticket.created_at).getTime())
    || detail.items.length > 1000 || detail.events.length > 5000) throw new Error("Os dados deste protocolo estão incompletos. Atualize antes de gerar o PDF.");
  for (const item of detail.items) {
    if (!validString(item.name, 500) || !Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 1000000
      || !validMoney(item.unit_amount) || !validMoney(item.unit_amount * item.quantity)) throw new Error("Confira os produtos e valores deste protocolo.");
  }
  for (const event of detail.events) {
    if (!validString(event.actor_name, 200) || !validString(event.action, 80) || !validString(event.note, event.action === "correct_products" ? 120000 : 4000, true)
      || !Number.isFinite(new Date(event.created_at).getTime())) throw new Error("Atualize o histórico deste protocolo antes de gerar o PDF.");
  }
  if (ticket.paid_on && ticketDate(ticket.paid_on) === "Data indisponível" || ticket.received_at && !Number.isFinite(new Date(ticket.received_at).getTime())) throw new Error("Confira as datas registradas neste protocolo.");
}
function printable(value: string, font: PDFFont) {
  const available = new Set(font.getCharacterSet());
  return [...value.normalize("NFC").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ")].map(char => char === "\n" || available.has(char.codePointAt(0)!) ? char : "?").join("");
}
function wrap(value: string, font: PDFFont, size: number, width: number) {
  const lines: string[] = [];
  for (const paragraph of printable(value, font).split("\n")) {
    let row = "";
    for (const word of paragraph.trim().split(/\s+/)) {
      if (!word) continue;
      const joined = row ? row + " " + word : word;
      if (font.widthOfTextAtSize(joined, size) <= width) { row = joined; continue; }
      if (row) { lines.push(row); row = ""; }
      for (const char of word) {
        if (row && font.widthOfTextAtSize(row + char, size) > width) { lines.push(row); row = ""; }
        row += char;
      }
    }
    lines.push(row);
  }
  return lines;
}
function money(value: number) { return (value / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replaceAll("\u00a0", " "); }

export async function buildTicketPdf(detail: OperationTicketDetail, store: TicketPdfStore): Promise<Uint8Array> {
  validate(detail, store);
  const ticket = detail.ticket, pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  pdf.setTitle("Protocolo " + ticket.number); pdf.setAuthor(store.name); pdf.setSubject(operationKindLabels[ticket.kind] + " · controle interno da loja");
  pdf.setCreator("Painel da loja"); pdf.setLanguage("pt-BR"); pdf.setCreationDate(new Date());
  let page!: PDFPage, y = 0;
  function draw(value: string, x: number, baseline: number, size = 10, strong = false, color = ink) {
    const font = strong ? bold : regular;
    page.drawText(printable(value, font), { x, y: baseline, size, font, color });
  }
  function nextPage(continued = false) {
    page = pdf.addPage([pageWidth, pageHeight]); y = pageHeight - 47;
    page.drawRectangle({ x: 0, y: pageHeight - 5, width: pageWidth, height: 5, color: cobalt });
    if (continued) {
      draw(ticket.number + " · continuação", margin, y, 10, true, cobalt); y -= 22;
    }
  }
  function ensure(height: number) { if (y - height < 76) nextPage(true); }
  function text(value: string, size = 10, strong = false, color = ink, width = contentWidth, x = margin, gap = 7) {
    const lines = wrap(value, strong ? bold : regular, size, width), leading = size * 1.5;
    for (const row of lines) { ensure(leading); draw(row, x, y, size, strong, color); y -= leading; }
    y -= gap;
  }
  function section(title: string) {
    ensure(55); y -= 9; page.drawLine({ start: { x: margin, y }, end: { x: pageWidth - margin, y }, thickness: .65, color: line });
    y -= 20; text(title.toLocaleUpperCase("pt-BR"), 8, true, cobalt, contentWidth, margin, 8);
  }
  function pair(label: string, value: string) {
    ensure(30); text(label, 8, false, muted, contentWidth, margin, 2); text(value, 10, false, ink, contentWidth, margin, 10);
  }
  function rightMoney(value: number, right: number, baseline: number, strong = false) {
    const label = printable(money(value), strong ? bold : regular), font = strong ? bold : regular;
    const size = Math.min(9, 9 * 83 / Math.max(1, font.widthOfTextAtSize(label, 9)));
    page.drawText(label, { x: right - font.widthOfTextAtSize(label, size), y: baseline, font, size, color: ink });
  }
  function tableHead() {
    ensure(48); page.drawRectangle({ x: margin, y: y - 21, width: contentWidth, height: 29, color: ice });
    draw("PRODUTO", margin + 9, y - 10, 8, true, muted); draw("QTD.", margin + 266, y - 10, 8, true, muted);
    draw("UNITÁRIO", margin + 314, y - 10, 8, true, muted); draw("SUBTOTAL", margin + 421, y - 10, 8, true, muted); y -= 39;
  }

  nextPage();
  text(store.name, 16, true, ink, contentWidth, margin, 4);
  const address = [store.address, store.city].filter(Boolean).join(" · ");
  const contact = [store.phone, store.email].filter(Boolean).join(" · ");
  if (address) text(address, 8, false, muted, contentWidth, margin, 2);
  if (contact) text(contact, 8, false, muted, contentWidth, margin, 2);
  y -= 15; text("Protocolo de atendimento", 23, true, ink, contentWidth, margin, 5);
  text(ticket.number, 13, true, cobalt, contentWidth, margin, 10);
  text(operationKindLabels[ticket.kind] + " · " + operationStatusLabels[ticket.status], 10, true, ink);
  if (ticket.legacy) text("Protocolo associado a um registro anterior. A data da ocorrência e os dados originais foram preservados.", 8, false, muted);

  section("Identificação");
  pair("Ocorrência", ticketDate(ticket.occurred_on));
  pair("Protocolo registrado em", ticketTime(ticket.created_at));
  pair("Responsável pelo registro", ticket.actor_name);
  pair(ticket.kind === "purchase" ? "Fornecedor" : "Cliente / atendimento", ticket.party_name || "Não informado");
  if (ticket.contact) pair("Contato", ticket.contact);
  if (ticket.order_id) pair("Pedido de origem", "#" + ticket.order_id.slice(0, 8));
  if (ticket.title) pair("Assunto", ticket.title);
  pair("Motivo / observações", ticket.reason || "Sem observações adicionais.");

  if (detail.invoice) {
    const document = detail.invoice.document;
    section("Documento de compra");
    pair("NF-e / série / emissão", document.number + " / " + document.series + " / " + ticketDate(document.issued_on));
    pair("Chave informada no XML", document.key);
    pair("Fornecedor / CPF ou CNPJ", document.supplier.name + " · " + document.supplier.document);
    pair("Destinatário / CPF ou CNPJ", document.recipient.name + " · " + document.recipient.document);
    for (const item of document.items) {
      const binding = detail.invoice.mappings.find(row => row.line === item.line);
      ensure(90); text(item.line + ". " + item.name,10,true);
      pair("Código / quantidade / unidade na nota",item.code + " · " + item.quantity.replace(".",",") + " " + item.unit);
      pair("Valor unitário original / total bruto", "R$ " + item.unit_price.replace(".",",") + " / " + money(item.product_total));
      if(item.discount) pair("Desconto do item",money(item.discount));
      if(item.freight) pair("Frete do item",money(item.freight));
      if(item.insurance) pair("Seguro do item",money(item.insurance));
      if(item.other) pair("Outras despesas do item",money(item.other));
      if(binding) pair("Vínculo com o estoque",binding.product_name + " · " + binding.stock_quantity + " unidades");
    }
    section("Valores originais da nota");
    for(const [label,amount] of invoiceAmounts(document)) pair(label,money(amount));
    text("Valores transcritos do XML, sem recálculo de impostos. Campos informativos podem estar incluídos nos produtos. Documento de controle interno, sem consulta ou validação fiscal.",9,false,muted);
  }
  if (!detail.invoice && detail.items.length) {
    section("Produtos vinculados"); tableHead();
    for (const item of detail.items) {
      const rows = wrap(item.name, regular, 9, 246), height = Math.max(rows.length * 13.5, 20) + 12;
      if (y - height < 76) { nextPage(true); tableHead(); }
      rows.forEach((row, index) => draw(row, margin + 9, y - index * 13.5, 9));
      draw(String(item.quantity), margin + 269, y, 9);
      rightMoney(item.unit_amount, margin + 401, y); rightMoney(item.unit_amount * item.quantity, pageWidth - margin - 9, y, true);
      y -= height; page.drawLine({ start: { x: margin, y: y + 5 }, end: { x: pageWidth - margin, y: y + 5 }, thickness: .4, color: line });
    }
  }
  section("Situação registrada");
  ensure(77); page.drawRectangle({ x: margin, y: y - 48, width: contentWidth, height: 65, color: ice });
  draw(ticket.kind === "purchase" ? "VALOR DA COMPRA" : "VALOR DE REFERÊNCIA", margin + 15, y, 8, true, muted);
  draw(money(ticket.amount), margin + 15, y - 30, 21, true, cobalt); y -= 73;
  if (ticket.kind === "purchase") {
    pair("Entrada dos itens no estoque", ticket.received_at ? "Registrada em " + ticketTime(ticket.received_at) : "Não registrada");
    pair("Pagamento da compra", ticket.paid_on ? "Registrado em " + ticketDate(ticket.paid_on) : "Não registrado");
  } else if (ticket.kind === "return") pair("Retorno dos itens ao estoque", ticket.received_at ? "Registrado em " + ticketTime(ticket.received_at) : "Não registrado");
  if (ticket.resolution) pair("Conclusão do atendimento", ticket.resolution);
  text("Este protocolo organiza o atendimento e seus registros. Consulte os recibos e lançamentos vinculados para conferir pagamentos.", 9, false, muted);

  if (detail.events.length) {
    section("Histórico do protocolo");
    for (const event of [...detail.events].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
      ensure(55); text(ticketEventLabel(event.action), 10, true, ink, contentWidth, margin, 2);
      text(ticketTime(event.created_at) + " · " + event.actor_name, 8, false, muted, contentWidth, margin, 3);
      if (event.note) text(event.note, 9, false, ink, contentWidth, margin, 8);
      else y -= 6;
    }
  }
  ensure(85); y -= 20;
  page.drawLine({ start: { x: margin, y }, end: { x: margin + 260, y }, thickness: .6, color: line }); y -= 18;
  text("Assinatura da loja", 8, false, muted, 260, margin, 2); text(store.name, 9, false, ink, 260);
  const pages = pdf.getPages();
  pages.forEach((current, index) => {
    current.drawLine({ start: { x: margin, y: 50 }, end: { x: pageWidth - margin, y: 50 }, thickness: .6, color: line });
    current.drawText("Controle interno da loja · " + ticket.number, { x: margin, y: 35, size: 7, font: regular, color: muted });
    current.drawText((index + 1) + " / " + pages.length, { x: pageWidth - margin - 31, y: 35, size: 7, font: regular, color: muted });
  });
  return pdf.save();
}
