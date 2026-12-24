import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

// Real React components/providers and real sales helpers. SSR does not run
// mutations, browser effects or network requests; authorization stays in RLS.
const require = createRequire(import.meta.url), modules = new Map();
function load(filename) {
  if (modules.has(filename)) return modules.get(filename).exports;
  if (filename.endsWith(".json")) return JSON.parse(fs.readFileSync(filename, "utf8"));
  const module = { exports: {} }; modules.set(filename, module);
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), { fileName: filename, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const scopedRequire = name => {
    if (name.endsWith(".css")) return {};
    if (!name.startsWith("@/") && !name.startsWith(".")) return require(name);
    const base = name.startsWith("@/") ? path.resolve("src", name.slice(2)) : path.resolve(path.dirname(filename), name);
    const resolved = [base, base + ".tsx", base + ".ts", base + ".json"].find(file => fs.existsSync(file) && fs.statSync(file).isFile());
    if (!resolved) throw new Error("Cannot resolve " + name);
    return load(resolved);
  };
  new Function("require", "module", "exports", code)(scopedRequire, module, module.exports);
  return module.exports;
}
const { StoreProvider } = load(path.resolve("src/components/store/StoreProvider.tsx"));
const { default: SalesPanel, summarizeSales, filterSales } = load(path.resolve("src/features/admin/SalesPanel.tsx"));
const { default: FinancialEntryEditor } = load(path.resolve("src/features/admin/FinancialEntryEditor.tsx"));
const { default: AdminPeriodFilter } = load(path.resolve("src/features/admin/AdminPeriodFilter.tsx"));
const { resolveReportPeriod } = load(path.resolve("src/features/admin/report-period.ts"));
const store = { id: "store-a", name: "Loja local", slug: "loja-local", domain: "local.example.test", logoPath: null, logoUrl: "/store-generic.svg", iconUrl: "/store-generic.svg", phone: "", instagram: "", directions: "", googleReviews: "", address: "", city: "", hours: "", email: "", isLegacy: false };
const order = (id, overrides = {}) => ({ id, store_id: store.id, created_by: "seller-a", seller_name: "Vendedor A", customer: "Cliente " + id, contact: "47900001111", created_at: "2026-12-24T01:30:00Z", notes: "Nota interna que não deve ser exibida", status: "confirmed", total: 10000, payment_method: "store_credit", installment_count: 3, down_payment: 1000, ...overrides });
const installment = (id, order_id, number, amount, due_date, overrides = {}) => ({ id, order_id, store_id: store.id, number, amount, due_date, created_at: "2026-12-23T12:00:00Z", ...overrides });
const payment = (id, order_id, installment_id, amount, overrides = {}) => ({ id, store_id: store.id, order_id, installment_id, amount, method: "pix", paid_on: "2026-12-23", receiver_name: "Vendedor A", receipt_number: id, created_at: "2026-12-23T12:00:00Z", voided_at: null, void_reason: null, ...overrides });
const data = {
  orders: [order("loan", { customer: "João da Loja" }), order("pix", { customer: "Cliente Pix", status: "paid", payment_method: "pix", total: 5000, down_payment: 0, installment_count: 1, created_by: "seller-b", seller_name: "Vendedor B" }), order("legacy", { customer: "Cliente anterior", status: "paid", payment_method: null, total: 2000, down_payment: null, installment_count: null }), order("pending", { customer: "NÃO MOSTRAR PENDENTE", status: "pending", total: 777777 }), order("cancelled", { customer: "NÃO MOSTRAR CANCELADO", status: "cancelled", total: 888888 }), order("foreign", { customer: "NÃO MOSTRAR OUTRA LOJA", store_id: "store-b", total: 999999 })],
  items: [{ id: "item-a", store_id: store.id, order_id: "loan", product_id: "phone", name: "iPhone Rosa · 128 GB", quantity: 1, unit_price: 10000, unit_cost: 987654321 }, { id: "item-b", store_id: store.id, order_id: "pix", product_id: "watch", name: "Relógio Azul", quantity: 2, unit_price: 2500, unit_cost: 876543210 }, { id: "foreign-item", store_id: "store-b", order_id: "loan", name: "ITEM FORA DA LOJA", quantity: 99, unit_price: 100, unit_cost: 765432109 }],
  installments: [installment("entry", "loan", 0, 1000, "2026-12-23"), installment("first", "loan", 1, 3000, "2027-01-31"), installment("second", "loan", 2, 3000, "2027-02-28"), installment("third", "loan", 3, 3000, "2027-03-31"), installment("pix-part", "pix", 1, 5000, "2026-12-23")],
  payments: [payment("entry-receipt", "loan", "entry", 1000), payment("first-receipt", "loan", "first", 3000), payment("void-receipt", "loan", "second", 3000, { voided_at: "2026-12-23T13:00:00Z", void_reason: "Correção do teste" }), payment("pix-receipt", "pix", "pix-part", 5000), payment("foreign-receipt", "loan", "second", 999900, { store_id: "store-b" })],
};
function render(component) { return renderToStaticMarkup(React.createElement(StoreProvider, { store }, component)); }
const text = html => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
let checks = 0;
function test(name, run) { try { run(); checks++; } catch (error) { error.message = name + ": " + error.message; throw error; } }

test("confirmed sales exclude unconfirmed, cancelled and foreign store records", () => {
  const rows = summarizeSales(data, store.id);
  assert.deepEqual(rows.map(row => row.order.id), ["loan", "pix", "legacy"]);
  assert.deepEqual(rows[0].items, [{ name: "iPhone Rosa · 128 GB", quantity: 1 }]);
  assert.equal(Object.hasOwn(rows[0].items[0], "unit_cost"), false);
});
test("balances and installment progress use active own-store payments and preserve legacy settlement", () => {
  const rows = summarizeSales(data, store.id), loan = rows[0];
  assert.equal(loan.received, 4000); assert.equal(loan.balance, 6000); assert.equal(loan.settled, false);
  assert.equal(loan.paidInstallments, 1); assert.equal(loan.installmentCount, 3); assert.equal(loan.entryAmount, 1000); assert.equal(loan.entryPaid, true);
  assert.equal(loan.nextDue, "2027-02-28");
  assert.equal(rows[1].received, 5000); assert.equal(rows[1].balance, 0); assert.equal(rows[1].settled, true);
  assert.equal(rows[2].received, 2000); assert.equal(rows[2].balance, 0); assert.equal(rows[2].settled, true);
  assert.deepEqual(rows.reduce((sum, row) => [sum[0] + row.order.total, sum[1] + row.received, sum[2] + row.balance], [0, 0, 0]), [17000, 11000, 6000]);
  const reversed = summarizeSales({ ...data, payments: data.payments.map(row => row.id === "entry-receipt" ? { ...row, voided_at: "2026-12-23T15:00:00Z" } : row) }, store.id)[0];
  assert.equal(reversed.entryPaid, false); assert.equal(reversed.received, 3000); assert.equal(reversed.balance, 7000);
});
test("filters find client, product, payment method, settlement and attributed seller", () => {
  const rows = summarizeSales(data, store.id), defaults = { search: "", status: "all", method: "all", seller: "all" };
  assert.deepEqual(filterSales(rows, { ...defaults, search: "joao" }).map(row => row.order.id), ["loan"]);
  assert.deepEqual(filterSales(rows, { ...defaults, search: "iphone rosa" }).map(row => row.order.id), ["loan"]);
  assert.deepEqual(filterSales(rows, { ...defaults, method: "pix" }).map(row => row.order.id), ["pix"]);
  assert.deepEqual(filterSales(rows, { ...defaults, status: "open" }).map(row => row.order.id), ["loan"]);
  assert.deepEqual(filterSales(rows, { ...defaults, status: "paid", seller: "seller-b" }).map(row => row.order.id), ["pix"]);
});

test("sales periods use Sao Paulo creation day and retain the current receipts of those sales", () => {
  const all = summarizeSales({ ...data, orders: [order("december", { created_at: "2027-01-01T01:30:00Z" }), order("january", { created_at: "2027-01-01T03:00:00Z" })] }, store.id);
  const defaults = { search: "", status: "all", method: "all", seller: "all" };
  assert.deepEqual(filterSales(all, { ...defaults, period: resolveReportPeriod("custom", "2026-12-31", "2026-12-31") }).map(row => row.order.id), ["december"]);
  assert.deepEqual(filterSales(all, { ...defaults, period: resolveReportPeriod("custom", "2027-01-01", "2027-01-31") }).map(row => row.order.id), ["january"]);
  assert.deepEqual(filterSales(all, { ...defaults, period: resolveReportPeriod("custom", "2027-01-31", "2027-01-01") }), []);
  const loan = filterSales(summarizeSales(data, store.id), { ...defaults, search: "João", period: resolveReportPeriod("custom", "2026-12-23", "2026-12-23") })[0];
  assert.equal(loan.received, 4000); assert.equal(loan.balance, 6000);
});
test("real sales panel presents totals, entry and monthly progress without internal cost or receipt payload", () => {
  const html = render(React.createElement(SalesPanel, { ...data, manager: true, onOpen() { throw Error("SSR must not open orders"); } })), content = text(html);
  for (const value of ["Total vendido", "R$ 170,00", "Recebido destas vendas", "R$ 110,00", "Saldo destas vendas", "R$ 60,00", "João da Loja", "1/3 parcelas pagas", "Entrada R$ 10,00 · recebida", "28/02/2027", "23/12/2026", "Abrir venda", "Período das vendas", "inclusive baixas de outras datas"]) assert.ok(content.includes(value), value);
  assert.match(html, /aria-label="Vendedor responsável"/);
  assert.doesNotMatch(html, /NÃO MOSTRAR|ITEM FORA DA LOJA|987654321|876543210|765432109|unit_cost|entry-receipt|void-receipt|Nota interna/);
});

test("period control exposes custom dates and invalid ranges without treating them as all time", () => {
  const props = { value: "custom", from: "2027-01-31", to: "2027-01-01", onChange() {}, onFromChange() {}, onToChange() {}, label: "Período dos registros" };
  const invalid = render(React.createElement(AdminPeriodFilter, props));
  assert.match(invalid, /type="date"/);
  assert.match(invalid, /aria-invalid="true"/);
  assert.match(invalid, /role="alert"/);
  assert.match(text(invalid), /A data inicial deve ser anterior ou igual à data final/);
  const valid = render(React.createElement(AdminPeriodFilter, { ...props, from: "2027-01-01", to: "2027-01-31" }));
  assert.doesNotMatch(valid, /aria-invalid="true"|role="alert"/);
  assert.match(text(valid), /01\/01\/2027 a 31\/01\/2027/);
});
test("seller view omits manager filter and empty state explains the confirmation workflow", () => {
  const staff = render(React.createElement(SalesPanel, { ...data, orders: [data.orders[0]], manager: false, onOpen() {} }));
  assert.doesNotMatch(staff, /aria-label="Vendedor responsável"|Vendedor B/);
  assert.match(text(staff), /Seu acesso mostra apenas as suas vendas/);
  const empty = render(React.createElement(SalesPanel, { orders: [data.orders[3], data.orders[4]], items: [], installments: [], payments: [], manager: true, onOpen() {} }));
  assert.match(text(empty), /As vendas confirmadas ficam aqui/);
  assert.match(text(empty), /Crie o pedido e confirme a venda/);
  assert.doesNotMatch(empty, /NÃO MOSTRAR/);
});
test("manual entry wording preserves API kinds and clearly separates sales and inventory", () => {
  const html = render(React.createElement(FinancialEntryEditor, { onClose() {}, async onSaved() {} }));
  const content = text(html);
  assert.match(content, /Outras entradas e despesas/);
  assert.match(content, /As vendas entram automaticamente pelas baixas dos pedidos/);
  assert.match(content, /Este lançamento(?: avulso)? não altera o estoque/);
  assert.match(content, /Protocolos.*Registrar compra/);
  assert.match(html, /value="expense"/); assert.match(html, /value="income"/);
  assert.match(content, /Saída \/ despesa avulsa/); assert.match(content, /Outra entrada/);
});
console.log(`Sales summary, active receipts, filtered orders and manual-entry SSR checks passed (${checks} scenarios; no network).`);
