import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
import QRCode from "qrcode";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";

const require = createRequire(import.meta.url);
function loadModule(path, overrides = {}) {
  const source = fs.readFileSync(path, "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", code)(id => Object.hasOwn(overrides, id) ? overrides[id] : require(id), module, module.exports);
  return module.exports;
}
const pix = loadModule("src/lib/pix.ts");
const { PIX_KEY_TYPES, normalizePixKey, normalizePixConfig, validatePixConfig, buildPixPayload, pixCrc16, pixTransactionId } = pix;
const config = Object.freeze({ key_type: "phone", key: "+5561912345678", receiver_name: "Fulano de Tal", receiver_city: "Brasília" });
const reference = "123e4567-e12b-12d1-a456-426655440000";
let scenarios = 0;
async function test(name, run) { try { await run(); scenarios++; } catch (error) { error.message = name + ": " + error.message; throw error; } }

// This parser is deliberately separate from the generator: lengths are consumed
// from UTF-8 bytes, nested templates are parsed independently, duplicate tags fail.
function parseTlv(value) {
  const buffer = Buffer.from(value, "utf8"), fields = new Map();
  let offset = 0;
  while (offset < buffer.length) {
    const header = buffer.subarray(offset, offset + 4).toString("ascii");
    assert.match(header, /^\d{4}$/, "a complete numeric TLV header is required");
    const id = header.slice(0, 2), length = Number(header.slice(2));
    assert.ok(length > 0 && offset + 4 + length <= buffer.length, "length consumes exactly the declared UTF-8 bytes");
    assert.ok(!fields.has(id), "a template cannot contain a duplicate tag");
    fields.set(id, buffer.subarray(offset + 4, offset + 4 + length).toString("utf8"));
    offset += length + 4;
  }
  assert.equal(offset, buffer.length);
  return fields;
}

await test("official Banco Central static example and standard checksum vectors", () => {
  // Manual de Padrões para Iniciação do Pix v2.11.0, static example §2.6.3.
  // https://www.bcb.gov.br/content/estabilidadefinanceira/pix/Regulamento_Pix/II_ManualdePadroesparaIniciacaodoPix.pdf
  const official = "00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D";
  assert.equal(pixCrc16("123456789"), "29B1");
  assert.equal(pixCrc16(official.slice(0, -4)), "1D3D");
  const fields = parseTlv(official);
  assert.equal(parseTlv(fields.get("26")).get("01"), reference);
  assert.equal(parseTlv(fields.get("62")).get("05"), "***");
  assert.equal(fields.get("63"), "1D3D");
});

await test("all key types normalize to current DICT formats without changing recipient", () => {
  assert.deepEqual(PIX_KEY_TYPES.map(item => item.value), ["phone", "email", "cpf", "cnpj", "random"]);
  for (const value of ["(61) 91234-5678", "61912345678", "55 61 91234-5678", "+55 (61) 91234-5678"]) assert.equal(normalizePixKey("phone", value), "+5561912345678");
  assert.equal(normalizePixKey("phone", "+44 7911 123456"), "+447911123456");
  assert.equal(normalizePixKey("email", " PIX@BCB.GOV.BR "), "pix@bcb.gov.br");
  assert.equal(normalizePixKey("cpf", "123.456.789-09"), "12345678909");
  assert.equal(normalizePixKey("cnpj", "00.038.166/0001-05"), "00038166000105");
  // Receita Federal's published alphanumeric check-digit example.
  // https://www.gov.br/receitafederal/pt-br/centrais-de-conteudo/publicacoes/documentos-tecnicos/cnpj/manual-dv-cnpj.pdf
  assert.equal(normalizePixKey("cnpj", "12.abc.345/01de-35"), "12ABC34501DE35");
  assert.equal(normalizePixKey("random", reference.toUpperCase()), reference);
  assert.deepEqual(normalizePixConfig(config), { ...config, receiver_name: "FULANO DE TAL", receiver_city: "BRASILIA" });
  assert.equal(config.receiver_city, "Brasília", "validation never mutates the original settings");
});

await test("invalid keys are rejected rather than silently selecting a different key", () => {
  const invalid = {
    phone: ["", "6191234567", "+05561912345678", "++5561912345678", "55+61912345678", "+55 61 81234-5678", "call61912345678", "+1234567890123456"],
    email: ["", "pix@", "pix @example.com", "pix@example..com", "pix@-example.com", "pix@example-.com", "pix@exam_ple.com", "é@example.com", "x".repeat(66) + "@example.com"],
    cpf: ["00000000000", "11111111111", "12345678900", "x12345678909", "1234567890"],
    cnpj: ["00000000000000", "00038166000106", "12ABC34501DE34", "12ABC34501DE3A", "12ABC34501DÉ35"],
    random: ["", reference.replaceAll("-", ""), reference.slice(0, -1), "customer-name-or-phone"],
  };
  for (const [type, values] of Object.entries(invalid)) for (const value of values) assert.throws(() => normalizePixKey(type, value), undefined, `${type}: ${value}`);
  assert.throws(() => normalizePixKey("other", "value"));
});

await test("receiver limits use normalized ASCII and reject control characters or overflow", () => {
  const edge = { ...config, receiver_name: "Á".repeat(25), receiver_city: "Ç".repeat(15) };
  assert.deepEqual(validatePixConfig(edge), {});
  assert.equal(normalizePixConfig(edge).receiver_name, "A".repeat(25));
  assert.equal(normalizePixConfig(edge).receiver_city, "C".repeat(15));
  assert.equal(normalizePixConfig({ ...config, receiver_name: "  Fuláno   de Tál  " }).receiver_name, "FULANO DE TAL");
  for (const raw of [null, [], {}, { ...config, key_type: "other" }, { ...config, key: null }, { ...config, receiver_name: "A".repeat(26) }, { ...config, receiver_city: "A".repeat(16) }, { ...config, receiver_name: "姓名" }, { ...config, receiver_name: "FULANO\nTAL" }, { ...config, receiver_city: "\u0000BRASILIA" }, { ...config, receiver_name: "123" }]) {
    assert.ok(Object.keys(validatePixConfig(raw)).length);
    assert.throws(() => normalizePixConfig(raw));
  }
});

await test("TLV fields contain exact key, amount, beneficiary, currency and reference", () => {
  const txid = pixTransactionId(reference), payload = buildPixPayload(config, 123456, txid);
  const fields = parseTlv(payload), account = parseTlv(fields.get("26"));
  assert.deepEqual([...fields.keys()], ["00", "26", "52", "53", "54", "58", "59", "60", "62", "63"]);
  assert.equal(fields.get("00"), "01");
  assert.equal(account.get("00"), "br.gov.bcb.pix");
  assert.equal(account.get("01"), "+5561912345678");
  assert.equal(fields.get("52"), "0000");
  assert.equal(fields.get("53"), "986");
  assert.equal(fields.get("54"), "1234.56");
  assert.equal(fields.get("58"), "BR");
  assert.equal(fields.get("59"), "FULANO DE TAL");
  assert.equal(fields.get("60"), "BRASILIA");
  assert.equal(parseTlv(fields.get("62")).get("05"), txid);
  assert.equal(fields.get("63"), pixCrc16(payload.slice(0, -4)));
  assert.equal(Buffer.byteLength(payload), payload.length, "generated payload is ASCII, so every declared byte remains interoperable");
  const privateFields = { ...config, customer_name: "PRIVATE CUSTOMER", customer_phone: "+5511999999999", seller_email: "private-seller@example.com", notes: "PRIVATE NOTES", cost: 67890, bank: "private bank metadata" };
  assert.equal(buildPixPayload(privateFields, 123456, txid), payload, "customer/seller data and bank metadata never enter the BR Code");
});

await test("the 77-byte key limit fits exactly into its 99-byte EMV template", () => {
  const key = "x".repeat(65) + "@example.com";
  assert.equal(key.length, 77);
  const fields = parseTlv(buildPixPayload({ ...config, key_type: "email", key }, 1, "A"));
  assert.equal(Buffer.byteLength(fields.get("26")), 99);
  assert.equal(parseTlv(fields.get("26")).get("01"), key);
  assert.throws(() => buildPixPayload({ ...config, key_type: "email", key: "x" + key }, 1, "A"));
});

await test("centavos are exact at both EMV amount boundaries and malformed input fails", () => {
  for (const [cents, expected] of [[1, "0.01"], [10, "0.10"], [100, "1.00"], [10001, "100.01"], [999999999999, "9999999999.99"]]) assert.equal(parseTlv(buildPixPayload(config, cents, "A")).get("54"), expected);
  for (const amount of [0, -1, 0.1, 1.1, NaN, Infinity, "100", Number.MAX_SAFE_INTEGER + 1, 1000000000000]) assert.throws(() => buildPixPayload(config, amount, "A"));
  for (const txid of ["", "A".repeat(26), "***", "contains spaces", "with-hyphen", "á", undefined, 12]) assert.throws(() => buildPixPayload(config, 1, txid));
});

await test("UUID transaction references are stable, full width and preserve all 128 bits", () => {
  const ids = ["00000000-0000-0000-0000-000000000000", reference, reference.slice(0, -1) + "1", "ffffffff-ffff-ffff-ffff-ffffffffffff"];
  const references = ids.map(pixTransactionId);
  assert.equal(new Set(references).size, ids.length);
  for (let index = 0; index < ids.length; index++) {
    const txid = references[index];
    assert.match(txid, /^[0-9A-Z]{25}$/);
    assert.equal(pixTransactionId(ids[index].toUpperCase()), txid);
    const recovered = [...txid].reduce((value, character) => value * 36n + BigInt(parseInt(character, 36)), 0n);
    assert.equal(recovered.toString(16).padStart(32, "0"), ids[index].replaceAll("-", ""));
  }
  for (const invalid of ["customer-name", "12345678909", reference.replaceAll("-", ""), "", null]) assert.throws(() => pixTransactionId(invalid));
});

await test("local QR generation produces a real PNG with a white quiet zone", async () => {
  const payload = buildPixPayload(config, 10001, pixTransactionId(reference));
  const image = await QRCode.toDataURL(payload, { type: "image/png", errorCorrectionLevel: "M", margin: 4, width: 280, color: { dark: "#171d29ff", light: "#ffffffff" } });
  assert.ok(image.startsWith("data:image/png;base64,"));
  const png = Buffer.from(image.split(",")[1], "base64");
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(png.readUInt32BE(16), 280);
  assert.equal(png.readUInt32BE(20), 280);
  // pngjs is qrcode's existing PNG dependency, resolved through that package.
  const { PNG } = createRequire(require.resolve("qrcode"))("pngjs");
  const decoded = PNG.sync.read(png);
  const moduleWidth = 280 / (QRCode.create(payload, { errorCorrectionLevel: "M" }).modules.size + 8);
  const quietPixels = Math.floor(4 * moduleWidth);
  let darkPixels = 0;
  for (let y = 0; y < 280; y++) for (let x = 0; x < 280; x++) {
    const rgba = [...decoded.data.subarray((y * 280 + x) * 4, (y * 280 + x) * 4 + 4)];
    if (x < quietPixels || y < quietPixels || x >= 280 - quietPixels || y >= 280 - quietPixels) assert.deepEqual(rgba, [255, 255, 255, 255]);
    else if (rgba[0] === 23) darkPixels++;
  }
  assert.ok(darkPixels > 1000, "QR contains visible dark modules inside its quiet zone");
});

await test("the admin component renders matching copy/paste data and clear manual reconciliation", () => {
  const format = loadModule("src/lib/format.ts");
  const { default: PixPaymentCode } = loadModule("src/features/admin/pix/PixPaymentCode.tsx", { "@/lib/pix": pix, "@/lib/format": format, "./pix-payment-code.css": {} });
  const html = renderToStaticMarkup(createElement(PixPaymentCode, { config, amount: 10001, reference }));
  assert.ok(html.includes(buildPixPayload(config, 10001, pixTransactionId(reference))));
  assert.ok(html.includes("FULANO DE TAL"));
  assert.ok(html.includes("Pix Copia e Cola"));
  assert.ok(html.includes("Depois de conferir o recebimento no banco, registre a baixa deste pagamento."));
  assert.ok(html.includes("Copiar Pix"));
  assert.ok(!html.includes("<img"), "a stale or unrelated QR image is never server-rendered before its payload is ready");
  const invalid = renderToStaticMarkup(createElement(PixPaymentCode, { config: { ...config, key: "invalid" }, amount: 10001, reference }));
  assert.ok(invalid.includes('role="alert"'));
  assert.ok(!invalid.includes("Pix Copia e Cola"));
});

console.log(`Pix passed: ${scenarios} scenarios; official BCB checksum, byte-level EMV fields, exact centavos, DICT formats, UUID references, PNG quiet zone and admin rendering.`);
