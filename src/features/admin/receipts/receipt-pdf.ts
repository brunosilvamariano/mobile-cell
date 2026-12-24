import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type PDFImage } from "pdf-lib";
import { normalizeReceipt, paymentMethodLabels, receiptDate, receiptMoney, receiptPaymentLabel, type ReceiptData } from "./receipt-data";
import { displayCustomerPhone } from "./whatsapp";

type Options = { voided?: boolean; logo?: { bytes: Uint8Array; type: "png" | "jpg" } };
const pageWidth = 595.28, pageHeight = 841.89, margin = 48, contentWidth = pageWidth - margin * 2;
const ink = rgb(.13, .14, .16), muted = rgb(.43, .44, .47), rule = rgb(.88, .86, .83), accent = rgb(.62, .39, .25), soft = rgb(.97, .95, .92);

/** Helvetica supports Portuguese accents; unsupported glyphs have an explicit safe fallback. */
function printable(value: string, font: PDFFont) {
  const available = new Set(font.getCharacterSet());
  return [...value.normalize("NFC").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ")].map(character => character === "\n" || available.has(character.codePointAt(0)!) ? character : "?").join("");
}
function wrap(value: string, font: PDFFont, size: number, width: number): string[] {
  const paragraphs = printable(value, font).split("\n"), lines: string[] = [];
  for (const paragraph of paragraphs) {
    const words = paragraph.trim().split(/\s+/), row: string[] = [];
    for (const word of words) {
      if (!word) continue;
      if (font.widthOfTextAtSize([...row, word].join(" "), size) <= width) { row.push(word); continue; }
      if (row.length) { lines.push(row.join(" ")); row.length = 0; }
      let part = "";
      for (const character of word) {
        if (part && font.widthOfTextAtSize(part + character, size) > width) { lines.push(part); part = ""; }
        part += character;
      }
      if (part) row.push(part);
    }
    lines.push(row.join(" "));
  }
  return lines;
}

export async function buildReceiptPdf(input: ReceiptData, options: Options = {}): Promise<Uint8Array> {
  const receipt = normalizeReceipt(input);
  if (!receipt) throw new Error("Os dados deste recibo estão incompletos. Reabra o pedido para atualizar.");
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  pdf.setTitle("Recibo " + receipt.receipt_number + (options.voided ? " · Estornado" : ""));
  pdf.setAuthor(receipt.store.name);
  pdf.setSubject("Comprovante de pagamento do pedido " + receipt.order.id);
  pdf.setCreator("Painel da loja");
  pdf.setLanguage("pt-BR");
  const issued = new Date(receipt.issued_at);
  pdf.setCreationDate(issued);
  let logo: PDFImage | undefined;
  if (options.logo) {
    try { logo = options.logo.type === "jpg" ? await pdf.embedJpg(options.logo.bytes) : await pdf.embedPng(options.logo.bytes); } catch { /* Store identification remains present even if an old logo cannot be decoded. */ }
  }
  let page!: PDFPage, y = 0;
  const draw = (value: string, x: number, baseline: number, size = 10, strong = false, color = ink) => {
    const font = strong ? bold : regular;
    page.drawText(printable(value, font), { x, y: baseline, size, font, color });
  };
  function amount(value: number, right: number, baseline: number, strong = false) {
    const font = strong ? bold : regular, label = printable(receiptMoney(value), font);
    const naturalWidth = font.widthOfTextAtSize(label, 9), size = Math.min(9, 9 * 78 / naturalWidth);
    page.drawText(label, { x: right - font.widthOfTextAtSize(label, size), y: baseline, size, font, color: ink });
  }
  function nextPage(continued = false) {
    page = pdf.addPage([pageWidth, pageHeight]);
    page.drawRectangle({ x: 0, y: pageHeight - 7, width: pageWidth, height: 7, color: accent });
    y = pageHeight - 47;
    if (continued) {
      draw(receipt!.store.name, margin, y, 11, true);
      y -= 20;
      draw("Recibo " + receipt!.receipt_number + " · continuação", margin, y, 9, false, muted);
      y -= 27;
    }
    if (options.voided) draw("ESTORNADO", pageWidth - margin - 99, pageHeight - 48, 12, true, rgb(.65, .2, .18));
  }
  function ensure(height: number) { if (y - height < 87) nextPage(true); }
  function text(value: string, { size = 10, strong = false, color = ink, width = contentWidth, x = margin, gap = 5 } = {}) {
    const font = strong ? bold : regular, lines = wrap(value, font, size, width), lineHeight = size * 1.5;
    for (const line of lines) { ensure(lineHeight); draw(line, x, y, size, strong, color); y -= lineHeight; }
    y -= gap;
  }
  function section(title: string) {
    ensure(50); y -= 6;
    page.drawLine({ start: { x: margin, y }, end: { x: pageWidth - margin, y }, thickness: .65, color: rule });
    y -= 19; text(title.toLocaleUpperCase("pt-BR"), { size: 7.5, strong: true, color: accent, gap: 4 });
  }
  function pair(label: string, value: string, strong = false) {
    const valueLines = wrap(value, strong ? bold : regular, 10, contentWidth - 177), height = Math.max(1, valueLines.length) * 15;
    ensure(height + 8); draw(label, margin, y, 9, false, muted);
    for (let index = 0; index < valueLines.length; index++) draw(valueLines[index], margin + 177, y - index * 15, 10, strong);
    y -= height + 3;
  }
  function fields(values: [string, string][], columns = 2) {
    const columnWidth = (contentWidth - 24 * (columns - 1)) / columns;
    for (let index = 0; index < values.length; index += columns) {
      const row = values.slice(index, index + columns).map(([label, value]) => ({ label, lines: wrap(value, regular, 9, columnWidth) }));
      const height = 15 + Math.max(...row.map(field => field.lines.length)) * 13 + 9;
      ensure(height);
      row.forEach((field, column) => {
        const x = margin + column * (columnWidth + 24);
        draw(field.label, x, y, 7.5, false, muted);
        field.lines.forEach((line, lineIndex) => draw(line, x, y - 14 - lineIndex * 13, 9));
      });
      y -= height;
    }
  }
  function itemHead() {
    ensure(43);
    page.drawRectangle({ x: margin, y: y - 20, width: contentWidth, height: 27, color: soft });
    draw("PRODUTO", margin + 10, y - 9, 7.5, true, muted);
    draw("QTD.", margin + 281, y - 9, 7.5, true, muted);
    draw("UNITÁRIO", margin + 327, y - 9, 7.5, true, muted);
    draw("SUBTOTAL", margin + 420, y - 9, 7.5, true, muted);
    y -= 36;
  }
  nextPage();
  if (logo) {
    const dimensions = logo.scaleToFit(125, 54);
    page.drawImage(logo, { x: margin, y: y - dimensions.height + 9, width: dimensions.width, height: dimensions.height });
    y -= dimensions.height + 12;
  }
  text(receipt.store.name, { size: 15, strong: true, width: options.voided ? contentWidth - 110 : contentWidth, gap: 4 });
  for (const detail of [[receipt.store.address, receipt.store.city].filter(Boolean).join(" · "), [receipt.store.phone, receipt.store.email].filter(Boolean).join(" · ")].filter(Boolean)) text(detail, { size: 8, color: muted, gap: 0 });
  y -= 16;
  text("Recibo de pagamento", { size: 22, strong: true, gap: 4 });
  const issueDate = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" }).format(issued);
  text("Nº " + receipt.receipt_number + " · emitido em " + issueDate, { size: 8, color: muted, gap: 6 });
  if (options.voided) text("Este recebimento foi estornado. Os valores abaixo preservam o registro original.", { size: 10, strong: true, color: rgb(.65, .2, .18), gap: 6 });

  section("Cliente e atendimento");
  fields([["Cliente", receipt.order.customer], ["Telefone / WhatsApp", displayCustomerPhone(receipt.order.contact) || "Não informado"], ["Pedido", "#" + receipt.order.id.slice(0, 8)], ["Responsável pela venda", receipt.order.seller_name || "Registro anterior"]]);

  section("Produtos do pedido");
  itemHead();
  for (const item of receipt.items) {
    const lines = wrap(item.name, regular, 9, 262), lineHeight = 13.5;
    const height = Math.max(lines.length * lineHeight, 20) + 11;
    if (y - height < 87) { nextPage(true); itemHead(); }
    for (let index = 0; index < lines.length; index++) draw(lines[index], margin + 10, y - index * lineHeight, 9);
    draw(String(item.quantity), margin + 287, y, 9);
    amount(item.unit_price, margin + 405, y);
    amount(item.unit_price * item.quantity, margin + contentWidth - 9, y, true);
    y -= height;
    page.drawLine({ start: { x: margin, y: y + 5 }, end: { x: pageWidth - margin, y: y + 5 }, thickness: .35, color: rule });
  }

  section("Recebimento registrado");
  fields([
    ["Referente a", receiptPaymentLabel(receipt)],
    ["Forma de pagamento", paymentMethodLabels[receipt.payment.method]],
    ["Data do recebimento", receiptDate(receipt.payment.paid_on)],
    ["Vencimento previsto", receiptDate(receipt.payment.due_date)],
    ["Recebido por", receipt.payment.receiver_name],
    ["Condição da compra", paymentMethodLabels[receipt.order.payment_method] + (receipt.order.payment_method === "credit" || receipt.order.payment_method === "store_credit" ? " · " + receipt.order.installment_count + "×" : "")],
  ], 3);
  if (receipt.order.down_payment > 0) pair("Entrada combinada", receiptMoney(receipt.order.down_payment));
  ensure(155); y -= 7;
  page.drawRectangle({ x: margin, y: y - 49, width: contentWidth, height: 64, color: soft });
  draw(options.voided ? "VALOR DO RECEBIMENTO ESTORNADO" : "VALOR RECEBIDO NESTE COMPROVANTE", margin + 14, y, 7.5, true, accent);
  draw(receiptMoney(receipt.payment.amount), margin + 14, y - 30, 22, true);
  y -= 72;
  pair("Total do pedido", receiptMoney(receipt.order.total));
  pair("Recebido até esta emissão", receiptMoney(receipt.paid_total));
  pair("Saldo na emissão", receiptMoney(receipt.balance), true);

  ensure(95); y -= 14;
  text(options.voided ? "Registro de recebimento estornado." : receipt.message || "Obrigado por nos escolher!", { size: 11, strong: true, color: accent, gap: 9 });
  y -= 9;
  page.drawLine({ start: { x: margin, y }, end: { x: margin + 245, y }, thickness: .7, color: rule });
  y -= 17;
  text(receipt.store.name, { size: 10, strong: true, width: 245, gap: 0 });
  text("Assinatura da loja", { size: 8, color: muted, width: 245 });

  const pages = pdf.getPages();
  for (let index = 0; index < pages.length; index++) {
    const current = pages[index];
    current.drawLine({ start: { x: margin, y: 54 }, end: { x: pageWidth - margin, y: 54 }, thickness: .6, color: rule });
    current.drawText("Comprovante não fiscal · valores registrados na emissão", { x: margin, y: 38, size: 7, font: regular, color: muted });
    current.drawText(`${index + 1} / ${pages.length}`, { x: pageWidth - margin - 25, y: 38, size: 7, font: regular, color: muted });
  }
  return pdf.save();
}
