import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import React from "react";
import ts from "typescript";

// Drive the actual list's effects and callbacks with local deferred responses.
// No browser session, external client, credentials or database is accessed.
const require = createRequire(import.meta.url), modules = new Map();
const STORE = "store-a";
let current, calls = [], saved = 0, opened = [];
const timers = new Map(); let nextTimer = 0;
const schedule = callback => { const id = ++nextTimer; timers.set(id, callback); return id; };
const cancel = id => timers.delete(id);
const sameDeps = (a, b) => Boolean(a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index])));
const hooks = { ...React,
  useState(initial) {
    const owner = current, index = owner.cursor++;
    if (!(index in owner.cells)) owner.cells[index] = typeof initial === "function" ? initial() : initial;
    return [owner.cells[index], value => { owner.cells[index] = typeof value === "function" ? value(owner.cells[index]) : value; }];
  },
  useRef(initial) {
    const owner = current, index = owner.cursor++;
    if (!(index in owner.cells)) owner.cells[index] = { current: initial };
    return owner.cells[index];
  },
  useEffect(effect, deps) {
    const owner = current, index = owner.cursor++, previous = owner.effects[index];
    if (!previous || !sameDeps(previous.deps, deps)) owner.pending.push(() => {
      previous?.cleanup?.(); owner.effects[index] = { deps, cleanup: effect() };
    });
  },
};
const inert = new Map(["AdminIcon", "AdminSelect", "AdminPeriodFilter", "OperationTicketEditor", "InvoiceImporter"].map(name => [name, function InertComponent() { return null; }]));
function load(filename) {
  if (modules.has(filename)) return modules.get(filename).exports;
  const module = { exports: {} }; modules.set(filename, module);
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), { fileName: filename, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const scopedRequire = name => {
    if (name === "react") return hooks;
    if (name.endsWith(".css")) return {};
    if (name === "@/components/store/StoreProvider") return { useStore: () => current.store };
    if (name === "./service") return { loadOperationReport: (storeId, filters) => new Promise((resolve, reject) => { calls.push({ storeId, filters, resolve, reject }); }) };
    const basename = name.split("/").at(-1);
    if (inert.has(basename)) return inert.get(basename);
    if (!name.startsWith("@/") && !name.startsWith(".")) return require(name);
    const base = name.startsWith("@/") ? path.resolve("src", name.slice(2)) : path.resolve(path.dirname(filename), name);
    const resolved = [base, base + ".tsx", base + ".ts"].find(file => fs.existsSync(file) && fs.statSync(file).isFile());
    assert.ok(resolved, "Cannot resolve " + name);
    return load(resolved);
  };
  new Function("require", "module", "exports", "setTimeout", "clearTimeout", code)(scopedRequire, module, module.exports, schedule, cancel);
  return module.exports;
}
const OperationsPanel = load(path.resolve("src/features/admin/operations/OperationsPanel.tsx")).default;
const product = { id: "phone", store_id: STORE, name: "Phone · 128 GB", price: 10000, cost: 6000, stock: 3, category: "Lacrado", photos: [], description: "", active: true, installment: null, months: 1, warranty: null };
const order = { id: "order", store_id: STORE, customer: "Cliente local", status: "confirmed", contact: "47900001111", total: 10000, notes: "", created_at: "2026-12-24T12:00:00Z" };
const ticket = (id, overrides = {}) => ({ id, store_id: STORE, number: "CMP-202612-" + id.padStart(6, "0"), kind: "purchase", status: "open", party_name: "Fornecedor " + id, title: "Compra local", occurred_on: "2026-12-24", actor_name: "Gestor local", amount: 10000, legacy: false, received_at: null, paid_on: null, ...overrides });
const report = (count = 1, tickets = [ticket("1")]) => ({ count, counts: { purchase: count, sale: 0, cancellation: 0, refund: 0, return: 0, open: count }, tickets });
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
function mount(overrides = {}) {
  const owner = { cells: [], effects: [], pending: [], cursor: 0, tree: null, store: { id: STORE }, props: { manager: true, connected: true, products: [product], orders: [order], items: [], revision: 1, async onSaved() { saved++; }, onOpen(id) { opened.push(id); }, ...overrides } };
  owner.render = () => { owner.cursor = 0; owner.pending = []; current = owner; owner.tree = OperationsPanel(owner.props); current = null; return owner; };
  owner.effectsNow = () => { const pending = owner.pending.splice(0); pending.forEach(run => run()); return owner.render(); };
  owner.button = label => nodes(owner.tree, node => node.type === "button" && (node.props["aria-label"] === label || text(node).trim() === label))[0];
  owner.period = () => nodes(owner.tree, node => node.type === inert.get("AdminPeriodFilter"))[0];
  owner.field = label => nodes(owner.tree, node => node.props?.["aria-label"] === label)[0];
  owner.editor = () => nodes(owner.tree, node => node.type === inert.get("OperationTicketEditor"))[0];
  owner.dispose = () => { owner.effects.forEach(effect => effect?.cleanup?.()); };
  return owner.render();
}
async function settle(owner) { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); return owner.render(); }
function runTimers() { const ready = [...timers.values()]; timers.clear(); ready.forEach(callback => callback()); }
function reset() { calls = []; timers.clear(); saved = 0; opened = []; }
let scenarios = 0;
async function test(name, run) { reset(); try { await run(); scenarios++; } catch (error) { error.message = name + ": " + error.message; throw error; } }

await test("monthly list requests are scoped and use server count across pages", async () => {
  const owner = mount().effectsNow();
  assert.equal(owner.period().props.value, "month");
  assert.equal(calls.length, 0, "query waits for debounce");
  runTimers(); assert.equal(calls.length, 1);
  assert.equal(calls[0].storeId, STORE); assert.equal(calls[0].filters.offset, 0); assert.equal(calls[0].filters.limit, 50);
  calls[0].resolve(report(151)); await settle(owner);
  assert.match(text(owner.tree), /Protocolos no filtro 151/);
  assert.match(text(owner.tree), /Em andamento 151/);
  assert.match(text(owner.tree), /1–50 de 151 protocolos/);
  assert.ok(owner.button("Abrir protocolo CMP-202612-000001"));
  owner.button("Próxima").props.onClick(); owner.render().effectsNow(); runTimers();
  assert.equal(calls[1].filters.offset, 50);
  assert.doesNotMatch(text(owner.tree), /Fornecedor 1/, "old page must disappear immediately");
  calls[1].resolve(report(151, [ticket("51")])); await settle(owner);
  assert.match(text(owner.tree), /51–100 de 151 protocolos/);
  owner.field("Tipo de protocolo").props.onChange({ target: { value: "return" } }); owner.render().effectsNow(); runTimers();
  assert.equal(calls[2].filters.offset, 0); assert.equal(calls[2].filters.kind, "return"); owner.dispose();
});
await test("invalid custom dates fail closed and cannot leave stale tickets or totals", async () => {
  const owner = mount().effectsNow(); runTimers(); calls[0].resolve(report()); await settle(owner);
  owner.period().props.onChange("custom"); owner.render();
  assert.doesNotMatch(text(owner.tree), /Fornecedor 1/);
  owner.effectsNow(); runTimers(); assert.equal(calls.length, 1);
  owner.period().props.onFromChange("2027-01-31"); owner.period().props.onToChange("2027-01-01"); owner.render().effectsNow(); runTimers();
  assert.equal(calls.length, 1); assert.doesNotMatch(text(owner.tree), /Fornecedor 1/);
  owner.period().props.onFromChange("2027-01-01"); owner.period().props.onToChange("2027-01-31"); owner.render().effectsNow(); runTimers();
  assert.deepEqual([calls[1].filters.from, calls[1].filters.to], ["2027-01-01", "2027-01-31"]); owner.dispose();
});
await test("outdated responses cannot overwrite a newer revision or store", async () => {
  const owner = mount().effectsNow(); runTimers();
  owner.props.revision = 2; owner.render().effectsNow(); runTimers();
  calls[0].resolve(report(1, [ticket("old")])); await settle(owner); assert.doesNotMatch(text(owner.tree), /Fornecedor old/);
  calls[1].resolve(report(1, [ticket("new")])); await settle(owner); assert.match(text(owner.tree), /Fornecedor new/);
  owner.store = { id: "store-b" }; owner.render(); assert.doesNotMatch(text(owner.tree), /Fornecedor new/);
  owner.effectsNow(); runTimers(); assert.equal(calls[2].storeId, "store-b"); owner.dispose();
  calls[2].resolve(report(1, [ticket("late")])); await settle(owner); assert.doesNotMatch(text(owner.tree), /Fornecedor late/);
});
await test("rapid search changes debounce requests and failed reports can retry", async () => {
  const owner = mount().effectsNow();
  const search = () => nodes(owner.tree, node => node.type === "input" && node.props.placeholder === "Buscar protocolo, cliente ou fornecedor")[0];
  search().props.onChange({ target: { value: "C" } }); owner.render().effectsNow();
  search().props.onChange({ target: { value: "CMP" } }); owner.render().effectsNow(); runTimers();
  assert.equal(calls.length, 1); assert.equal(calls[0].filters.search, "CMP");
  calls[0].reject(new Error("Falha local de teste")); await settle(owner);
  assert.match(text(owner.tree), /Falha local de teste/);
  owner.button("Tentar novamente").props.onClick(); owner.render().effectsNow(); runTimers(); assert.equal(calls.length, 2); owner.dispose();
});
await test("staff cannot create purchases and return availability respects source-store orders", () => {
  const staff = mount({ manager: false });
  assert.equal(staff.button("Registrar compra"), undefined); assert.ok(staff.button("Abrir devolução"));
  assert.match(text(staff.tree), /Seu acesso mostra apenas os protocolos das suas vendas/);
  const noOrder = mount({ manager: false, orders: [{ ...order, status: "pending" }, { ...order, store_id: "foreign" }] });
  assert.equal(noOrder.button("Abrir devolução"), undefined);
  const offline = mount({ connected: false }).effectsNow(); runTimers(); assert.equal(calls.length, 0);
  assert.equal(offline.button("Registrar compra").props.disabled, true); assert.match(text(offline.tree), /Conecte o painel/);
});
await test("a created purchase refreshes before opening its scoped protocol", async () => {
  const owner = mount().effectsNow();
  owner.button("Registrar compra").props.onClick(); owner.render(); assert.equal(owner.editor().props.kind, "purchase");
  await owner.editor().props.onCreated("created-ticket"); owner.render();
  assert.equal(saved, 1); assert.deepEqual(opened, ["created-ticket"]); assert.equal(owner.editor(), undefined); owner.dispose();
});
await test("legacy and purchase progress are visible without duplicating money into report totals", async () => {
  const owner = mount().effectsNow(); runTimers(); calls[0].resolve(report(1, [ticket("legacy", { legacy: true, received_at: "2026-12-24T01:30:00Z", paid_on: "2026-12-24", status: "resolved" })])); await settle(owner);
  for (const value of ["Registro anterior", "Estoque recebido em 23/12/2026", "Compra paga em 24/12/2026", "Valor de referência", "Os valores dos protocolos são referências da operação"]) assert.ok(text(owner.tree).includes(value), value);
  owner.button("Abrir protocolo CMP-202612-legacy").props.onClick(); assert.deepEqual(opened, ["legacy"]); owner.dispose();
});
console.log(`Operation panel checks passed (${scenarios} scenarios; real effect callbacks, scoped debounced queries, pagination, invalid dates and stale-response guards; no network).`);
