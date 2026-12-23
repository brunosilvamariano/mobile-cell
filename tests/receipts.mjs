import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";
import { PDFDocument, PDFArray, decodePDFRawStream } from "pdf-lib";

const require = createRequire(import.meta.url), cache = new Map();
function load(filename) {
  if (cache.has(filename)) return cache.get(filename).exports;
  const module = { exports: {} }; cache.set(filename, module);
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), { fileName: filename, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const scopedRequire = name => name.startsWith(".") ? load(path.resolve(path.dirname(filename), name + ".ts")) : require(name);
  new Function("require", "module", "exports", code)(scopedRequire, module, module.exports);
  return module.exports;
}
const data = load(path.resolve("src/features/admin/receipts/receipt-data.ts"));
const whatsapp = load(path.resolve("src/features/admin/receipts/whatsapp.ts"));
const { buildReceiptPdf } = load(path.resolve("src/features/admin/receipts/receipt-pdf.ts"));
const sample = () => ({
  version: 1, receipt_number: "REC-2026-000123", issued_at: "2026-12-23T15:20:00Z",
  store: { name: "Loja Própria · Teste", logo_path: null, phone: "(47) 99999-1111", email: "loja@example.test", address: "Rua das Acácias, 123", city: "Joinville / SC" },
  order: { id: "11111111-1111-4111-8111-111111111111", customer: "João de Araújo", contact: "(47) 99159-7258", seller_name: "Vendedora Cássia", total: 250000, cash_total: 240000, payment_method: "store_credit", installment_count: 4, down_payment: 50000, created_at: "2026-12-20T12:00:00Z" },
  items: [{ name: "iPhone 13 · 128 GB · Azul", quantity: 1, unit_price: 250000 }],
  payment: { id: "22222222-2222-4222-8222-222222222222", installment_number: 1, amount: 50000, paid_on: "2026-12-22", due_date: "2026-12-23", method: "pix", receiver_name: "Vendedor André" },
  paid_total: 100000, balance: 150000, message: "Obrigado por nos escolher!",
});
let scenarios = 0;
function test(name, run) { return Promise.resolve().then(run).then(() => { scenarios++; }, error => { error.message = name + ": " + error.message; throw error; }); }
async function pdfText(bytes) {
  const document = await PDFDocument.load(bytes);
  const pages = [];
  for (const page of document.getPages()) {
    const contents = page.node.Contents();
    const streams = contents instanceof PDFArray ? contents.asArray() : [contents];
    const lines = [];
    for (const reference of streams) {
      const stream = document.context.lookup(reference), operators = Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1");
      for (const match of operators.matchAll(/<([a-f\d]+)>\s*Tj/gi)) lines.push(new TextDecoder("windows-1252").decode(Buffer.from(match[1], "hex")));
    }
    pages.push(lines.join("\n"));
  }
  return { document, pages, text: pages.join("\n") };
}

await test("normalization preserves the receipt while dropping all internal fields", () => {
  const raw = sample(); raw.cost = 987654321; raw.items[0].unit_cost = 777777; raw.store.secret_key = "must-stay-private";
  const normalized = data.normalizeReceipt(raw);
  assert.ok(normalized); assert.equal(normalized.order.customer, "João de Araújo");
  assert.doesNotMatch(JSON.stringify(normalized), /987654321|777777|must-stay-private|unit_cost|secret_key/);
  normalized.items[0].name = "Changed locally";
  assert.equal(raw.items[0].name, "iPhone 13 · 128 GB · Azul");
});
await test("malformed records and contradictory money cannot produce receipts", async () => {
  for (const mutate of [r => r.balance++, r => r.payment.amount = 0, r => r.payment.paid_on = "2026-02-30", r => r.order.installment_count = 0, r => r.payment.method = "unknown", r => r.paid_total = -1, r => r.items[0].quantity = 0]) {
    const value = sample(); mutate(value);
    assert.equal(data.normalizeReceipt(value), null);
    await assert.rejects(buildReceiptPdf(value));
  }
  assert.equal(data.normalizeReceipt(null), null);
  assert.equal(data.normalizeReceipt({}), null);
});
await test("BR WhatsApp uses the actual customer number without guessing a DDD", () => {
  for (const number of ["(47) 99159-7258", "+55 (47) 99159-7258", "5547991597258"]) assert.equal(whatsapp.whatsappNumber(number), "5547991597258");
  assert.equal(whatsapp.whatsappNumber("(55) 99999-1111"), "5555999991111");
  assert.equal(whatsapp.whatsappNumber("(11) 3333-4444"), "551133334444");
  for (const invalid of ["991597258", "", "sem telefone", "test@example.test", "+1 202 555 0199", "(20) 99159-7258", "47991597258 ramal 22", "javascript:alert(1)"]) assert.equal(whatsapp.whatsappUrl(invalid), null);
  const url = new URL(whatsapp.whatsappUrl("(47) 99159-7258", "Olá, João! & tudo bem?"));
  assert.equal(url.origin, "https://wa.me"); assert.equal(url.pathname, "/5547991597258"); assert.equal(url.searchParams.get("text"), "Olá, João! & tudo bem?");
});
await test("receipt messages describe the selected payment and preserve contact privacy", () => {
  const receipt = sample(), message = whatsapp.receiptWhatsAppMessage(receipt);
  assert.match(message, /Parcela 1 de 4/); assert.match(message, /João de Araújo/); assert.match(message, /Vendedor André/); assert.match(message, /Obrigado por nos escolher!/);
  assert.doesNotMatch(message, /https?:|secret|unit_cost|2400/);
  receipt.payment.installment_number = 0; assert.equal(data.receiptPaymentLabel(receipt), "Entrada");
  receipt.order.payment_method = "credit"; receipt.payment.installment_number = 1; assert.match(data.receiptPaymentLabel(receipt), /cartão · 4×/);
  assert.match(whatsapp.receiptWhatsAppMessage(receipt, true), /foi estornado/);
  assert.doesNotMatch(whatsapp.receiptWhatsAppMessage(receipt, true), /Recebido em/);
});
await test("real PDF contains the customer, commercial values, authors, dates and signature field", async () => {
  const bytes = await buildReceiptPdf(sample());
  assert.equal(Buffer.from(bytes).subarray(0, 5).toString(), "%PDF-");
  const result = await pdfText(bytes);
  if (process.argv.includes("--artifact")) { fs.mkdirSync("artifacts", { recursive: true }); fs.writeFileSync("artifacts/receipt-preview.pdf", bytes); }
  assert.equal(result.pages.length, 1, "an ordinary receipt fits on one A4 page");
  assert.equal(result.document.getTitle(), "Recibo REC-2026-000123"); assert.equal(result.document.getAuthor(), "Loja Própria · Teste");
  for (const expected of ["Recibo de pagamento", "João de Araújo", "Vendedora Cássia", "Vendedor André", "iPhone 13", "128 GB", "Parcela 1 de 4", "R$ 500,00", "R$ 2.500,00", "R$ 1.000,00", "R$ 1.500,00", "22/12/2026", "23/12/2026", "Assinatura da loja", "Obrigado por nos escolher!", "Comprovante não fiscal"]) assert.ok(result.text.replaceAll("\u00a0", " ").includes(expected), expected);
  assert.doesNotMatch(result.text, /unit_cost|chave secreta|240000/);
  assert.equal(result.document.catalog.get(require("pdf-lib").PDFName.of("OpenAction")), undefined);
});
await test("long catalogs paginate without losing products, ending, receipt identity or page counts", async () => {
  const receipt = sample();
  receipt.items = Array.from({ length: 100 }, (_, i) => ({ name: `PRODUTO-${String(i).padStart(3, "0")} · ${"Descrição com acabamento e detalhes ".repeat(4)}`.slice(0, 160), quantity: 1, unit_price: 2500 }));
  const result = await pdfText(await buildReceiptPdf(receipt));
  assert.ok(result.pages.length > 3);
  for (let i = 0; i < 100; i++) assert.ok(result.text.includes("PRODUTO-" + String(i).padStart(3, "0")), "product " + i);
  assert.match(result.pages.at(-1), /Obrigado por nos escolher!/);
  result.pages.forEach((text, index) => { assert.ok(text.includes("Comprovante não fiscal")); assert.ok(text.includes(`${index + 1} / ${result.pages.length}`)); if (index > 0) assert.ok(text.includes(receipt.receipt_number)); });
});
await test("voided receipts are marked as historical reversals and Unicode cannot crash the download", async () => {
  const receipt = sample(); receipt.order.customer = "João 😀 王"; receipt.items[0].name += " 🔵";
  const result = await pdfText(await buildReceiptPdf(receipt, { voided: true }));
  assert.match(result.text, /ESTORNADO/); assert.match(result.text, /recebimento foi estornado/); assert.match(result.text, /João/);
  assert.match(result.document.getTitle(), /Estornado/);
  assert.match(data.receiptFilename({ ...receipt, receipt_number: "../../REC-12\r\n" }, true), /^recibo-[a-zA-Z\d_-]+-estornado\.pdf$/);
});
console.log(`Receipt PDF, immutable DTO, values, dates, pagination and customer WhatsApp checks passed (${scenarios} scenarios; no network).`);
