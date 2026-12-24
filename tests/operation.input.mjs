import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import React from "react";
import ts from "typescript";

// Production input validation and editor handlers, with only UI shells and the
// external RPC inert. All values and identities below are local test fixtures.
const require = createRequire(import.meta.url), modules = new Map();
const STORE = "input-store-a", REQUEST = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
let active, calls = [], created = [], closed = 0, failure = null;
const hooks = { ...React,
  useState(initial) {
    const owner = active, index = owner.cursor++;
    if (!(index in owner.cells)) owner.cells[index] = typeof initial === "function" ? initial() : initial;
    return [owner.cells[index], value => { owner.cells[index] = typeof value === "function" ? value(owner.cells[index]) : value; }];
  },
  useRef(initial) {
    const owner = active, index = owner.cursor++;
    if (!(index in owner.cells)) owner.cells[index] = { current: initial };
    return owner.cells[index];
  },
};
const inert = new Map(["AdminDialog", "AdminDrawerHeader", "AdminSelect", "AdminMoneyInput"].map(name => [name, function InertComponent() { return null; }]));
function load(filename) {
  if (modules.has(filename)) return modules.get(filename).exports;
  const module = { exports: {} }; modules.set(filename, module);
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), { fileName: filename, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const scopedRequire = name => {
    if (name === "react") return hooks;
    if (name.endsWith(".css")) return {};
    if (name === "@/components/store/StoreProvider") return { useStore: () => ({ id: STORE }) };
    if (name === "./service") return { createOperationTicket: async (...args) => { calls.push(structuredClone(args)); if (failure) throw failure; return "created-local-ticket"; } };
    const basename = name.split("/").at(-1);
    if (inert.has(basename)) return inert.get(basename);
    if (!name.startsWith("@/") && !name.startsWith(".")) return require(name);
    const base = name.startsWith("@/") ? path.resolve("src", name.slice(2)) : path.resolve(path.dirname(filename), name);
    const resolved = [base, base + ".tsx", base + ".ts"].find(file => fs.existsSync(file) && fs.statSync(file).isFile());
    assert.ok(resolved, "Cannot resolve " + name);
    return load(resolved);
  };
  new Function("require", "module", "exports", code)(scopedRequire, module, module.exports);
  return module.exports;
}
const { createTicketInput, purchaseTotal } = load(path.resolve("src/features/admin/operations/operation-input.ts"));
const { default: OperationTicketEditor } = load(path.resolve("src/features/admin/operations/OperationTicketEditor.tsx"));
const { reportToday } = load(path.resolve("src/features/admin/report-period.ts"));
const today = reportToday();
function tomorrow() { const date = new Date(today + "T12:00:00Z"); date.setUTCDate(date.getUTCDate() + 1); return date.toISOString().slice(0, 10); }
const product = (id, overrides = {}) => ({ id, store_id: STORE, name: "Modelo " + id + " · 128 GB", category: "Lacrado", photos: [], description: "", price: 100000, cost: 60000, stock: 7, installment: null, months: 1, warranty: null, active: true, ...overrides });
const products = [product("phone"), product("watch"), product("accessory")];
const order = (overrides = {}) => ({ id: "local-order", store_id: STORE, customer: "Cliente local", contact: "47900001111", status: "confirmed", total: 200000, notes: "", created_at: "2026-12-24T12:00:00Z", ...overrides });
const orderItems = [
  { id: "item-phone", store_id: STORE, order_id: "local-order", product_id: "phone", name: "Telefone vendido", quantity: 2, unit_price: 80000, unit_cost: 50000 },
  { id: "item-watch", store_id: STORE, order_id: "local-order", product_id: "watch", name: "Relógio vendido", quantity: 1, unit_price: 40000, unit_cost: 20000 },
];
const line = (overrides = {}) => ({ key: "draft-phone", product_id: "phone", quantity: 2, unit_amount: "1.500,25", ...overrides });
const input = (overrides = {}) => ({ kind: "purchase", requestId: REQUEST, storeId: STORE, partyName: " Fornecedor local ", contact: " (47) 90000-1111 ", title: " Pedido local ", reason: " Compra conferida na loja ", date: today, products, purchaseLines: [line()], order: undefined, orderItems: [], returnQuantities: {}, ...overrides });
const returnInput = (overrides = {}) => input({ kind: "return", order: order(), orderItems, returnQuantities: { "item-phone": 1 }, partyName: "Fornecedor que deve ser ignorado", ...overrides });
function nodes(root, predicate) {
  if (!root || typeof root !== "object") return [];
  return [...(predicate(root) ? [root] : []), ...React.Children.toArray(root.props?.children).flatMap(child => nodes(child, predicate))];
}
function text(root) {
  if (root == null || typeof root === "boolean") return "";
  if (typeof root === "string" || typeof root === "number") return String(root);
  if (Array.isArray(root)) return root.map(text).join(" ");
  return text(root.props?.children);
}
function mount(kind = "purchase", overrides = {}) {
  const owner = { cells: [], cursor: 0, tree: null, props: { kind, products, orders: [order()], items: orderItems, onClose() { closed++; }, async onCreated(id) { created.push(id); }, ...overrides } };
  owner.render = () => { owner.cursor = 0; active = owner; owner.tree = OperationTicketEditor(owner.props); active = null; return owner; };
  owner.buttons = label => nodes(owner.tree, node => node.type === "button" && text(node).trim() === label);
  owner.cost = index => nodes(owner.tree, node => node.type === inert.get("AdminMoneyInput"))[index];
  owner.purchaseQuantities = () => nodes(owner.tree, node => node.type === "input" && node.props.type === "number");
  owner.changeCost = (index, value) => { owner.cost(index).props.onValueChange(value); return owner.render(); };
  owner.changeQuantity = (index, value) => { owner.purchaseQuantities()[index].props.onChange({ target: { value } }); return owner.render(); };
  owner.row = name => nodes(owner.tree, node => node.props?.className === "operation-return-line" && text(node).includes(name))[0];
  owner.selectReturn = (name, checked = true) => { const row = owner.row(name); assert.ok(row, name); nodes(row, node => node.type === "input" && node.props.type === "checkbox")[0].props.onChange({ target: { checked } }); return owner.render(); };
  owner.returnQuantity = name => nodes(owner.row(name), node => node.type === "input" && node.props.type === "number")[0];
  owner.changeReturn = (name, value) => { const field = owner.returnQuantity(name); assert.ok(field); field.props.onChange({ target: { value } }); return owner.render(); };
  owner.values = overrides => ({ party_name: "Fornecedor local", title: "Documento local", reason: "Itens conferidos no atendimento", occurred_on: today, ...overrides });
  owner.submit = async values => { calls = []; created = []; closed = 0; const form = nodes(owner.tree, node => node.type === "form")[0]; await form.props.onSubmit({ preventDefault() {}, currentTarget: values }); return owner.render(); };
  return owner.render();
}
let scenarios = 0;
async function test(name, run) { calls = []; created = []; closed = 0; failure = null; try { await run(); scenarios++; } catch (error) { error.message = name + ": " + error.message; throw error; } }
const OriginalFormData = globalThis.FormData;
globalThis.FormData = class { constructor(values) { this.values = values; } get(name) { return this.values[name] ?? null; } };
try {
  await test("purchase payload uses exact localized centavos and trimmed supplier information", () => {
    const payload = createTicketInput(input({ purchaseLines: [line(), line({ key: "draft-watch", product_id: "watch", quantity: 3, unit_amount: "0,01" })] }));
    assert.equal(purchaseTotal([line(), line({ product_id: "watch", quantity: 3, unit_amount: "0,01" })]), 300053);
    assert.deepEqual(payload.items, [{ product_id: "phone", quantity: 2, unit_amount: 150025 }, { product_id: "watch", quantity: 3, unit_amount: 1 }]);
    assert.deepEqual([payload.request_id, payload.party_name, payload.contact, payload.title, payload.reason, payload.occurred_on], [REQUEST, "Fornecedor local", "(47) 90000-1111", "Pedido local", "Compra conferida na loja", today]);
    for (const field of ["store_id", "stock", "received_at", "paid_on", "financial_entry_id"]) assert.equal(Object.hasOwn(payload, field), false);
    assert.equal(createTicketInput(input({ title: " " })).title, "Compra de estoque");
  });
  await test("zero, negative, ambiguous and excessively precise unit costs are rejected", () => {
    for (const unit_amount of ["", " ", "0", "0,00", "-1", "1.234", "1,234", "0,001", "1.5.0", "1e3", "NaN", "Infinity", "90.000.000.000,01"]) {
      assert.throws(() => purchaseTotal([line({ unit_amount })]), undefined, unit_amount);
      assert.throws(() => createTicketInput(input({ purchaseLines: [line({ unit_amount })] })), undefined, unit_amount);
    }
    assert.equal(purchaseTotal([line({ quantity: 1, unit_amount: "1.25" })]), 125);
    assert.equal(purchaseTotal([line({ quantity: 1, unit_amount: "R$ 2.499,29" })]), 249929);
  });
  await test("purchase quantity limits and aggregate overflow are enforced before saving", () => {
    for (const quantity of [0, -1, 1.5, 1000001, NaN, Infinity, "1"]) assert.throws(() => createTicketInput(input({ purchaseLines: [line({ quantity })] })), undefined, String(quantity));
    assert.equal(purchaseTotal([line({ quantity: 1000000, unit_amount: "0,01" })]), 1000000);
    assert.equal(purchaseTotal([line({ quantity: 1, unit_amount: "90.000.000.000,00" })]), 9000000000000);
    assert.throws(() => purchaseTotal([line({ quantity: 2, unit_amount: "90.000.000.000,00" })]), /limite/);
    assert.equal(purchaseTotal([line({ quantity: 1, unit_amount: "45.000.000.000,00" }), line({ product_id: "watch", quantity: 1, unit_amount: "45.000.000.000,00" })]), 9000000000000);
    assert.throws(() => purchaseTotal([line({ quantity: 1, unit_amount: "90.000.000.000,00" }), line({ product_id: "watch", quantity: 1, unit_amount: "0,01" })]), /limite/);
  });
  await test("purchase products must be unique and belong to the selected store", () => {
    assert.throws(() => createTicketInput(input({ purchaseLines: [line(), line()] })), /mesmo produto/);
    assert.throws(() => createTicketInput(input({ purchaseLines: [line({ product_id: "missing" })] })), /nesta loja/);
    assert.throws(() => createTicketInput(input({ products: [product("phone", { store_id: "another-store" })] })), /nesta loja/);
    assert.throws(() => createTicketInput(input({ purchaseLines: [] })), /1 a 100/);
    const many = Array.from({ length: 101 }, (_, index) => ({ key: "key" + index, product_id: "product" + index, quantity: 1, unit_amount: "0,01" }));
    assert.throws(() => createTicketInput(input({ purchaseLines: many, products: many.map(row => product(row.product_id)) })), /1 a 100/);
    assert.equal(createTicketInput(input({ purchaseLines: many.slice(0, 100), products: many.map(row => product(row.product_id)) })).items.length, 100);
  });
  await test("required descriptions, supplier and occurrence dates are validated for both ticket types", () => {
    for (const template of [input(), returnInput()]) {
      for (const date of ["", " ", "2026-02-30", "2026-02-29", "2026-2-01", "2026-13-01", "2026-12-24T12:00:00Z", tomorrow()]) assert.throws(() => createTicketInput({ ...template, date }), /data válida/, date);
      for (const reason of ["", "    ", "abcd", "x".repeat(1001)]) assert.throws(() => createTicketInput({ ...template, reason }), /motivo/);
      assert.throws(() => createTicketInput({ ...template, title: "x".repeat(161) }), /referência/);
      assert.throws(() => createTicketInput({ ...template, contact: "1".repeat(61) }), /telefone/);
      assert.equal(createTicketInput({ ...template, date: "2024-02-29", reason: "  abcde  " }).reason, "abcde");
    }
    for (const partyName of ["", " ", "A", "x".repeat(161)]) assert.throws(() => createTicketInput(input({ partyName })), /fornecedor/);
  });
  await test("returns contain source item IDs and quantities, never client-supplied prices or supplier identity", () => {
    const payload = createTicketInput(returnInput({ title: " ", contact: "telefone que não deve substituir cliente", orderItems: orderItems.map(row => ({ ...row, unit_price: -999999, unit_cost: 888888 })), returnQuantities: { "item-phone": 2, "item-watch": 1 } }));
    assert.deepEqual(payload.items, [{ order_item_id: "item-phone", quantity: 2 }, { order_item_id: "item-watch", quantity: 1 }]);
    assert.equal(payload.order_id, "local-order"); assert.equal(payload.title, "Devolução de produtos");
    for (const field of ["party_name", "contact", "amount", "unit_price", "unit_cost", "stock", "received_at", "paid_on"]) assert.equal(Object.hasOwn(payload, field), false);
    assert.equal(JSON.stringify(payload).includes("999999"), false);
  });
  await test("selected zero or malformed return quantities never disappear from validation", () => {
    assert.throws(() => createTicketInput(returnInput({ returnQuantities: {} })), /Escolha/);
    for (const quantity of [0, -1, 1.5, 3, NaN, Infinity, "1"]) {
      assert.throws(() => createTicketInput(returnInput({ returnQuantities: { "item-phone": quantity } })), /quantidade/, String(quantity));
      assert.throws(() => createTicketInput(returnInput({ returnQuantities: { "item-phone": 1, "item-watch": quantity === 1 ? 0 : quantity } })), /quantidade/, "mixed " + String(quantity));
    }
    assert.deepEqual(createTicketInput(returnInput({ returnQuantities: { "item-phone": 2 } })).items, [{ order_item_id: "item-phone", quantity: 2 }]);
  });
  await test("returns reject cancelled, pending, foreign and unrelated source items", () => {
    for (const source of [undefined, order({ status: "cancelled" }), order({ status: "pending" }), order({ store_id: "another-store" })]) assert.throws(() => createTicketInput(returnInput({ order: source })), /venda confirmada/);
    for (const items of [[], orderItems.map(row => ({ ...row, store_id: "another-store" })), orderItems.map(row => ({ ...row, order_id: "different-order" }))]) assert.throws(() => createTicketInput(returnInput({ orderItems: items })), /quantidade/);
    assert.throws(() => createTicketInput(returnInput({ returnQuantities: { "nonexistent-item": 1 } })), /quantidade/);
    assert.equal(createTicketInput(returnInput({ order: order({ status: "paid" }) })).kind, "return");
  });
  await test("real purchase editor submits the latest cost, quantity and form values in centavos", async () => {
    const owner = mount().changeCost(0, "1.250,05").changeQuantity(0, "3");
    await owner.submit(owner.values({ title: "Nova referência" }));
    assert.equal(calls.length, 1); assert.equal(calls[0][0], STORE);
    assert.deepEqual(calls[0][1].items, [{ product_id: "phone", quantity: 3, unit_amount: 125005 }]);
    assert.equal(calls[0][1].title, "Nova referência"); assert.deepEqual(created, ["created-local-ticket"]);
    assert.match(text(owner.tree), /Criar o protocolo não movimenta estoque nem registra uma saída/);
  });
  await test("real editor rejects invalid draft costs and duplicate purchase products without reaching the RPC", async () => {
    const owner = mount().changeCost(0, "0,00");
    await owner.submit(owner.values()); assert.equal(calls.length, 0); assert.equal(created.length, 0);
    owner.changeCost(0, "10,00"); owner.buttons("+ Adicionar produto")[0].props.onClick(); owner.render();
    const selectors = nodes(owner.tree, node => node.type === inert.get("AdminSelect"));
    assert.equal(selectors.length, 2);
    selectors[1].props.onChange({ target: { value: "phone" } }); owner.render();
    await owner.submit(owner.values()); assert.equal(calls.length, 0); assert.match(text(owner.tree), /mesmo produto/);
  });
  await test("selected return with cleared quantity remains visible and checked until corrected or explicitly unchecked", async () => {
    const owner = mount("return").selectReturn("Telefone vendido").selectReturn("Relógio vendido").changeReturn("Relógio vendido", "");
    assert.ok(owner.returnQuantity("Relógio vendido"), "cleared selected quantity remains editable");
    assert.equal(owner.returnQuantity("Relógio vendido").props.value, "");
    assert.equal(nodes(owner.row("Relógio vendido"), node => node.type === "input" && node.props.type === "checkbox")[0].props.checked, true);
    await owner.submit(owner.values()); assert.equal(calls.length, 0); assert.match(text(owner.tree), /quantidade/);
    owner.changeReturn("Relógio vendido", "1"); await owner.submit(owner.values());
    assert.deepEqual(calls[0][1].items, [{ order_item_id: "item-phone", quantity: 1 }, { order_item_id: "item-watch", quantity: 1 }]);
    owner.selectReturn("Relógio vendido", false); assert.equal(owner.returnQuantity("Relógio vendido"), undefined);
    await owner.submit(owner.values()); assert.deepEqual(calls[0][1].items, [{ order_item_id: "item-phone", quantity: 1 }]);
  });
  await test("editor only offers source-store products and eligible sales", () => {
    const purchase = mount("purchase", { products: [...products, product("foreign", { store_id: "another-store", name: "OUTRA LOJA" })] });
    assert.doesNotMatch(text(purchase.tree), /OUTRA LOJA/);
    const returns = mount("return", { orders: [order(), order({ id: "bad-foreign", store_id: "another-store", customer: "FORA DA LOJA" }), order({ id: "bad-cancelled", status: "cancelled", customer: "VENDA CANCELADA" }), order({ id: "bad-pending", status: "pending", customer: "VENDA PENDENTE" })] });
    assert.doesNotMatch(text(returns.tree), /FORA DA LOJA|VENDA CANCELADA|VENDA PENDENTE/);
  });
  await test("retry after an external failure keeps the same request identity and editable draft", async () => {
    const owner = mount().changeCost(0, "1.499,90"); failure = new Error("Falha externa local de teste");
    await owner.submit(owner.values()); assert.equal(calls.length, 1); assert.equal(created.length, 0);
    const request = calls[0][1].request_id;
    assert.match(text(owner.tree), /Falha externa local de teste/);
    assert.equal(owner.cost(0).props.value, "1.499,90");
    failure = null; await owner.submit(owner.values());
    assert.equal(calls[0][1].request_id, request); assert.deepEqual(created, ["created-local-ticket"]);
  });
} finally { globalThis.FormData = OriginalFormData; }

console.log(`Operation input/editor checks passed (${scenarios} scenarios; exact centavos, bounded quantities, source-store validation, explicit zero returns and real submit handlers; no network).`);
