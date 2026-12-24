import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const require = createRequire(import.meta.url);
const compile = filename => ts.transpileModule(fs.readFileSync(filename,"utf8"), { fileName: filename, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
const helperFile = path.resolve("src/lib/money-input.ts");
const helperModule = { exports: {} };
new Function("require","module","exports",compile(helperFile))(require,helperModule,helperModule.exports);
const { parseMoneyInputCents: parse, formatMoneyInput: format, MAX_MONEY_INPUT_CENTS: maximum } = helperModule.exports;
let scenarios = 0;
async function test(name, run) { try { await run(); scenarios++; } catch (error) { error.message = name + ": " + error.message; throw error; } }

await test("natural reais, decimal compatibility and currency pastes preserve exact centavos", () => {
  for (const [value,cents,display] of [["500",50000,"500,00"],["0,29",29,"0,29"],["500.25",50025,"500,25"],["1.500,25",150025,"1.500,25"],[" R$\u00a01.500,25 ",150025,"1.500,25"],["001,2",120,"1,20"],["0",0,"0,00"],["1.000.500,01",100050001,"1.000.500,01"]]) {
    assert.equal(parse(value),cents); assert.equal(format(value),display);
  }
  assert.equal(format(""),""); assert.equal(format("  "),"");
});

await test("ambiguous or malformed money cannot become a different payable amount", () => {
  for (const value of ["", " ","-500","+500","1e3","0x10","1.234","1,234","1,500.25","1.50,25","1.0000,25","00.500,25","500,000","R$R$500","$500","500 25","NaN","Infinity","500,", ",50"]) assert.throws(()=>parse(value),value);
});

await test("formatting round trips every cent and enforces the payment API bound", () => {
  for (const cents of [0,1,9,10,29,99,100,50000,150025,999999,9999999999,maximum-1,maximum]) {
    const whole = Math.floor(cents/100), fraction = String(cents%100).padStart(2,"0");
    const display = format(whole+","+fraction);
    assert.equal(parse(display),cents,display);
  }
  assert.throws(()=>parse("90.000.000.000,01"));
  assert.throws(()=>parse("999999999999999999999999"));
});

const moneyComponentModule = { exports:{} };
new Function("require","module","exports",compile(path.resolve("src/features/admin/AdminMoneyInput.tsx"))) (name => name === "@/lib/money-input" ? helperModule.exports : name.endsWith(".css") ? {} : require(name), moneyComponentModule,moneyComponentModule.exports);
const MoneyInput = moneyComponentModule.exports.default;

await test("the money field has one labelable input and a fixed noneditable currency prefix", () => {
  const html = renderToStaticMarkup(React.createElement(MoneyInput,{name:"amount",value:"1.500,25",onValueChange:()=>{},required:true,disabled:true,minCents:1}));
  assert.equal((html.match(/<input\b/g)||[]).length,1);
  assert.match(html,/<span aria-hidden="true">R\$<\/span>/);
  assert.match(html,/inputMode="decimal"/); assert.match(html,/type="text"/);
  assert.match(html,/value="1.500,25"/); assert.match(html,/name="amount"/);
  assert.match(html,/required=""/); assert.match(html,/disabled=""/);
});

let mutated = [], saved = 0, closed = 0;
const uiModule = {exports:{}};
const testReact = {...React,useState: value=>[typeof value === "function"?value():value,()=>{}]};
await test("the field keeps whole-reais typing and formats only on blur without rewriting invalid text", () => {
  const module={exports:{}};
  new Function("require","module","exports",compile(path.resolve("src/features/admin/AdminMoneyInput.tsx")))(name=>name==="react"?testReact:name==="@/lib/money-input"?helperModule.exports:name.endsWith(".css")?{}:require(name),module,module.exports);
  const changes=[]; let validity="";
  const field=value=>React.Children.toArray(module.exports.default({value,required:true,minCents:1,onValueChange:next=>changes.push(next)}).props.children).find(child=>child.type==="input");
  const input=field("500");
  input.props.onChange({currentTarget:{value:"5000",setCustomValidity:message=>{validity=message;}}});
  assert.deepEqual(changes,["5000"],"typing never shifts digits into centavos or adds separators");
  changes.length=0;
  input.props.onBlur({currentTarget:{setCustomValidity:message=>{validity=message;}}});
  assert.deepEqual(changes,["500,00"]); assert.equal(validity,"");
  changes.length=0;
  field("1.234").props.onBlur({currentTarget:{setCustomValidity:message=>{validity=message;}}});
  assert.deepEqual(changes,[]); assert.ok(validity,"ambiguous values remain visible with validation");
});
const financialRequire = name => {
  if (name === "react") return testReact;
  if (name === "@/components/store/StoreProvider") return {useStore:()=>({id:"store-only-this-test"})};
  if (name === "@/lib/money-input") return helperModule.exports;
  if (name === "./service") return {mutate:async (...args)=>{mutated.push(args);}};
  if (name.startsWith("./")) return {default:()=>null};
  return require(name);
};
new Function("require","module","exports",compile(path.resolve("src/features/admin/FinancialEntryEditor.tsx")))(financialRequire,uiModule,uiModule.exports);
function findForm(node) {
  if (!node || typeof node !== "object") return null;
  if (node.type === "form") return node;
  for (const child of React.Children.toArray(node.props?.children)) { const found = findForm(child); if (found) return found; }
  return null;
}
const form = findForm(uiModule.exports.default({onClose:()=>{closed++;},onSaved:async()=>{saved++;}}));
assert.ok(form);
const OriginalFormData = globalThis.FormData;
let rawAmount = "";
globalThis.FormData = class { get(name) { return {amount:rawAmount,kind:"expense",description:"Compra local de teste",date:"2026-12-24"}[name] ?? null; }};
try {
  await test("the actual finance submit sends integer cents from the displayed Brazilian amount", async () => {
    rawAmount="1.500,25";
    await form.props.onSubmit({preventDefault(){},currentTarget:{}});
    assert.deepEqual(mutated,[["store-only-this-test","add_financial_entry",{p_kind:"expense",p_amount:150025,p_description:"Compra local de teste",p_date:"2026-12-24"}]]);
    assert.equal(saved,1); assert.equal(closed,1);
  });
  await test("invalid, empty and zero finance values never reach the mutation", async () => {
    mutated=[]; saved=0; closed=0;
    for (const invalid of ["-500","1.234","", "0,00","1e3","90.000.000.000,01"]) {
      rawAmount=invalid; await form.props.onSubmit({preventDefault(){},currentTarget:{}});
    }
    assert.equal(mutated.length,0); assert.equal(saved,0); assert.equal(closed,0);
  });
} finally { globalThis.FormData=OriginalFormData; }

console.log(`Money input checks passed (${scenarios} scenarios; exact centavos, natural typing, safe formatting and actual finance payload, no network).`);
