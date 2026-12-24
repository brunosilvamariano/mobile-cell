import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import React from "react";
import ts from "typescript";

// Real FinancePanel renders/effects, with deferred local report responses. This
// catches stale financial data on the render before effect cleanup can run.
const require = createRequire(import.meta.url), modules = new Map();
let active, calls = [], opened = [];
const timers = new Map(); let timerId = 0;
const sameDeps = (a, b) => Boolean(a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index])));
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
  useEffect(effect, deps) {
    const owner = active, index = owner.cursor++, previous = owner.effects[index];
    if (!previous || !sameDeps(previous.deps, deps)) owner.pending.push(() => { previous?.cleanup?.(); owner.effects[index] = { deps, cleanup: effect() }; });
  },
};
const inert = new Map(["AdminSelect", "AdminPeriodFilter"].map(name => [name, function InertComponent() { return null; }]));
function load(filename) {
  if (modules.has(filename)) return modules.get(filename).exports;
  const module = { exports: {} }; modules.set(filename, module);
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), { fileName: filename, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const scopedRequire = name => {
    if (name === "react") return hooks;
    if (name.endsWith(".css")) return {};
    if (name === "@/components/store/StoreProvider") return { useStore: () => active.store };
    if (name === "./service") return { loadFinanceReport: (storeId, filters) => new Promise((resolve, reject) => calls.push({ storeId, filters, resolve, reject })) };
    const basename = name.split("/").at(-1);
    if (inert.has(basename)) return inert.get(basename);
    if (!name.startsWith("@/") && !name.startsWith(".")) return require(name);
    const base = name.startsWith("@/") ? path.resolve("src", name.slice(2)) : path.resolve(path.dirname(filename), name);
    const resolved = [base, base + ".tsx", base + ".ts"].find(file => fs.existsSync(file) && fs.statSync(file).isFile());
    assert.ok(resolved, "Cannot resolve " + name);
    return load(resolved);
  };
  const schedule = callback => { const id = ++timerId; timers.set(id, callback); return id; };
  new Function("require", "module", "exports", "setTimeout", "clearTimeout", code)(scopedRequire, module, module.exports, schedule, id => timers.delete(id));
  return module.exports;
}
const FinancePanel = load(path.resolve("src/features/admin/operations/FinancePanel.tsx")).default;
const entry = (id, overrides = {}) => ({ id, store_id: "finance-store-a", description: "Lançamento " + id, kind: "income", amount: 100, occurred_on: "2026-12-24", order_id: null, ticket_id: "ticket" + id, ticket_number: "VEN-202612-000001", ...overrides });
const report = (id = "atual", overrides = {}) => ({ count: 151, income: 123456, expense: 23456, entries: [entry(id)], ...overrides });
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
function mount() {
  const owner = { cells: [], effects: [], pending: [], cursor: 0, tree: null, store: { id: "finance-store-a" }, props: { connected: true, revision: { version: 1 }, onOpenTicket(id) { opened.push(id); } } };
  owner.render = () => { owner.cursor = 0; owner.pending = []; active = owner; owner.tree = FinancePanel(owner.props); active = null; return owner; };
  owner.effectsNow = () => { owner.pending.splice(0).forEach(run => run()); return owner.render(); };
  owner.period = () => nodes(owner.tree, node => node.type === inert.get("AdminPeriodFilter"))[0];
  owner.button = label => nodes(owner.tree, node => node.type === "button" && text(node).trim() === label)[0];
  owner.search = value => { nodes(owner.tree, node => node.type === "input" && node.props.placeholder === "Buscar descrição ou protocolo")[0].props.onChange({ target: { value } }); return owner.render(); };
  owner.content = () => text(owner.tree).replace(/\s+/g, " ").trim();
  owner.dispose = () => owner.effects.forEach(effect => effect?.cleanup?.());
  return owner.render();
}
function runTimers() { const scheduled = [...timers.values()]; timers.clear(); scheduled.forEach(callback => callback()); }
async function settle(owner) { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); return owner.render(); }
let scenarios = 0;
async function test(name, run) { calls = []; opened = []; timers.clear(); try { await run(); scenarios++; } catch (error) { error.message = name + ": " + error.message; throw error; } }

await test("financial totals and counts cover the full server filter rather than the visible page", async () => {
  const owner = mount().effectsNow(); runTimers();
  assert.equal(calls[0].storeId, "finance-store-a"); assert.equal(calls[0].filters.offset, 0); assert.equal(calls[0].filters.limit, 50);
  calls[0].resolve(report()); await settle(owner);
  for (const value of ["R$ 1.234,56", "R$ 234,56", "R$ 1.000,00", "151 lançamentos", "todos os lançamentos do filtro"]) assert.ok(owner.content().includes(value), value);
  owner.button("Ver protocolo ↗").props.onClick(); assert.deepEqual(opened, ["ticketatual"]);
  owner.button("Próxima →").props.onClick(); owner.render();
  assert.doesNotMatch(owner.content(), /Lançamento atual|R\$ 1\.234,56/, "page changes immediately hide old entries and totals");
  owner.effectsNow(); runTimers(); assert.equal(calls[1].filters.offset, 50); owner.dispose();
});
await test("filter changes hide the previous report before the next effect runs", async () => {
  const owner = mount().effectsNow(); runTimers(); calls[0].resolve(report("anterior")); await settle(owner);
  owner.search("novo");
  assert.doesNotMatch(owner.content(), /Lançamento anterior|R\$ 1\.234,56/);
  assert.match(owner.content(), /Consultando lançamentos/);
  owner.effectsNow(); runTimers(); assert.equal(calls[1].filters.search, "novo");
  calls[1].resolve(report("novo", { count: 1, income: 1500, expense: 0 })); await settle(owner);
  assert.match(owner.content(), /Lançamento novo/); assert.match(owner.content(), /R\$ 15,00/); owner.dispose();
});
await test("a changed store or revision cannot render financial data loaded for the previous context", async () => {
  const owner = mount().effectsNow(); runTimers(); calls[0].resolve(report("privado")); await settle(owner);
  owner.props.revision = { version: 2 }; owner.render(); assert.doesNotMatch(owner.content(), /Lançamento privado|R\$ 1\.234,56/);
  owner.effectsNow(); runTimers();
  owner.store = { id: "finance-store-b" }; owner.render();
  calls[1].resolve(report("resposta antiga")); await settle(owner);
  assert.doesNotMatch(owner.content(), /Lançamento privado|resposta antiga|R\$ 1\.234,56/);
  owner.effectsNow(); runTimers(); assert.equal(calls[2].storeId, "finance-store-b"); owner.dispose();
});
await test("invalid custom ranges clear results and do not request all-time totals", async () => {
  const owner = mount().effectsNow(); runTimers(); calls[0].resolve(report()); await settle(owner);
  owner.period().props.onChange("custom"); owner.render(); assert.doesNotMatch(owner.content(), /Lançamento atual|R\$ 1\.234,56/);
  owner.effectsNow(); runTimers(); assert.equal(calls.length, 1);
  owner.period().props.onFromChange("2027-01-31"); owner.period().props.onToChange("2027-01-01"); owner.render().effectsNow(); runTimers();
  assert.equal(calls.length, 1); assert.match(owner.content(), /data inicial deve ser anterior/); owner.dispose();
});
await test("old failures cannot replace a newer successful report, and retry is scoped", async () => {
  const owner = mount().effectsNow(); runTimers();
  owner.search("novo").effectsNow(); runTimers(); calls[1].resolve(report("novo")); await settle(owner);
  calls[0].reject(new Error("Falha de outro filtro")); await settle(owner); assert.doesNotMatch(owner.content(), /Falha de outro filtro/); assert.match(owner.content(), /Lançamento novo/);
  owner.search("erro").effectsNow(); runTimers(); calls[2].reject(new Error("Falha local")); await settle(owner);
  assert.match(owner.content(), /Falha local/); owner.button("Tentar novamente").props.onClick(); owner.render(); assert.doesNotMatch(owner.content(), /Falha local/);
  owner.effectsNow(); runTimers(); assert.equal(calls.length, 4); owner.dispose();
});
await test("disconnection and unmount discard results from pending queries", async () => {
  const owner = mount().effectsNow(); runTimers();
  owner.props.connected = false; owner.render(); calls[0].resolve(report("após desconexão")); await settle(owner);
  assert.doesNotMatch(owner.content(), /após desconexão|R\$ 1\.234,56/);
  owner.effectsNow(); runTimers(); assert.equal(calls.length, 1);
  owner.props.connected = true; owner.render().effectsNow(); runTimers(); owner.dispose();
  calls[1].resolve(report("após desmontagem")); await settle(owner); assert.doesNotMatch(owner.content(), /após desmontagem|R\$ 1\.234,56/);
});
console.log(`Finance panel checks passed (${scenarios} scenarios; full server aggregates, first-render isolation, context revisions, invalid periods and deferred-response guards; no network).`);
