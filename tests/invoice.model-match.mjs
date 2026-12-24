import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import React from 'react';
import ts from 'typescript';
import {invoiceXml} from './fixtures/invoice.sample.mjs';
const require=createRequire(import.meta.url),cache=new Map();
let active,calls=[];
const hooks={...React,useState(initial){const owner=active,index=owner.cursor++;if(!(index in owner.cells))owner.cells[index]=typeof initial==='function'?initial():initial;return[owner.cells[index],value=>{owner.cells[index]=typeof value==='function'?value(owner.cells[index]):value;}];},useRef(initial){const owner=active,index=owner.cursor++;if(!(index in owner.cells))owner.cells[index]={current:initial};return owner.cells[index];},useEffect(){}};
const inert=new Map(['AdminDialog','AdminDrawerHeader','AdminSelect','ProductEditor','InvoiceSummary'].map(name=>[name,function Inert(){return null;}]));
function load(filename){filename=path.resolve(filename);if(!path.extname(filename))filename+='.ts';if(cache.has(filename))return cache.get(filename).exports;const module={exports:{}};cache.set(filename,module);const code=ts.transpileModule(fs.readFileSync(filename,'utf8'),{fileName:filename,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;new Function('require','module','exports',code)(name=>{if(name==='react')return hooks;if(name.endsWith('.css'))return{};if(name==='@/components/store/StoreProvider')return{useStore:()=>active.store};if(name==='../service')return{mutate:async(...args)=>{calls.push(structuredClone(args));return'11111111-1111-4111-8111-111111111111';}};const base=name.split('/').at(-1);if(inert.has(base))return inert.get(base);return name.startsWith('.')?load(path.resolve(path.dirname(filename),name)):require(name);},module,module.exports);return module.exports;}
const {checkInvoiceModel:check,invoiceReviewKey:reviewKey,invoiceBindingAllowed:allowed}=load('src/features/admin/invoices/invoice-model-match.ts');
let checks=0;
for(const [source,target,status] of [
 ['iPhone 13 128 GB','iPhone 13 · 128 GB','match'],
 ['APPLE IPHONE13 128GB PRETO','iPhone 13 · 128 GB','match'],
 ['IPHONE13PROMAX256GB','iPhone 13 Pro Max · 256 GB','match'],
 ['iPhone 13 128 GB - demonstracao','iPhone 13 Pro · 128 GB','mismatch'],
 ['iPhone 13 256 GB','iPhone 13 Pro Max · 256 GB','mismatch'],
 ['iPhone 13 Pro 128 GB','iPhone 13 Pro Max · 128 GB','mismatch'],
 ['iPhone 13 128 GB','iPhone 14 · 128 GB','mismatch'],
 ['iPhone 13 128 GB','iPhone 13 · 256 GB','mismatch'],
 ['iPhone 14 Plus 128 GB','iPhone 14 · 128 GB','mismatch'],
 ['iPhone 13 mini 128 GB','iPhone 13 · 128 GB','mismatch'],
 ['iPhone 16 Pro 1 TB','iPhone 16 Pro · 1024 GB','match'],
 ['Apple Watch Series 9 45 mm','Apple Watch Series 10 · 45 mm GPS','mismatch'],
 ['Apple Watch Series 9 45 mm','Apple Watch Series 9 · 41 mm GPS','mismatch'],
 ['Apple Watch Ultra 2 49mm','Apple Watch Ultra 2 · 49 mm GPS + Cellular','match'],
 ['Apple Watch SE (2nd generation) 44mm','Apple Watch SE 2 · 44 mm GPS','match'],
 ['Apple Watch SE 44mm','Apple Watch SE 2 · 44 mm GPS','unknown'],
 ['Capa para iPhone 13 128 GB','iPhone 13 · 128 GB','mismatch'],
 ['iPhone 13 128GB com capa','iPhone 13 · 128 GB','match'],
 ['CELULAR REFERENCIA AP001','iPhone 13 · 128 GB','unknown'],
 ['iPhone 13','iPhone 13 · 128 GB','unknown'],
 ['iPhone 13 128 GB / iPhone 14 256 GB','iPhone 13 · 128 GB','unknown'],
 ['iPhone 13 128 GB e 256 GB','iPhone 13 · 128 GB','unknown'],
 ['Samsung Galaxy S23 128 GB','iPhone 13 · 128 GB','unknown'],
 ['iPhone 13 128 GB',undefined,'pending'],
]){assert.equal(check(source,target).status,status,source+' vs '+target);checks++;}
const product={id:'base',name:'iPhone 13 · 128 GB',category:'Seminovo'};
assert.equal(allowed('CELULAR AP001',product,''),false);checks++;
assert.equal(allowed('CELULAR AP001',product,reviewKey('CELULAR AP001',product)),true);checks++;
assert.equal(allowed('iPhone 13 Pro 128 GB',product,reviewKey('iPhone 13 Pro 128 GB',product)),false);checks++;
assert.equal(allowed('CELULAR AP001',{...product,name:'iPhone 14 · 128 GB'},reviewKey('CELULAR AP001',product)),false);checks++;

const Importer=load('src/features/admin/invoices/InvoiceImporter.tsx').default;
const STORE='00000000-0000-4000-8000-000000000001';
const products=[product,{id:'pro',name:'iPhone 13 Pro · 128 GB',category:'Seminovo'},{id:'max',name:'iPhone 13 Pro Max · 256 GB',category:'Seminovo'},{id:'base256',name:'iPhone 13 · 256 GB',category:'Seminovo'}].map(row=>({...row,store_id:STORE}));
function nodes(root,predicate){if(!root||typeof root!=='object')return[];return[...(predicate(root)?[root]:[]),...React.Children.toArray(root.props?.children).flatMap(child=>nodes(child,predicate))];}
function text(root){return typeof root==='string'||typeof root==='number'?String(root):root&&typeof root==='object'?React.Children.toArray(root.props?.children).map(text).join(''):'';}
const owner={cells:[],cursor:0,store:{id:STORE}},props={products,onClose(){},onCatalogSaved:async()=>{},onCreated:async()=>{}};
function render(){active=owner;owner.cursor=0;return Importer(props);}
let tree=render();const flush=()=>new Promise(resolve=>setImmediate(resolve));
async function upload(content){const input=nodes(tree,node=>node.type==='input'&&node.props.type==='file')[0];const bytes=new TextEncoder().encode(content);input.props.onChange({target:{files:[{name:'nota.xml',size:bytes.length,arrayBuffer:async()=>bytes.buffer}]}});await flush();tree=render();}
function select(index,id){nodes(tree,node=>node.type===inert.get('AdminSelect'))[index].props.onChange({target:{value:id}});tree=render();}
function confirm(){nodes(tree,node=>node.type==='input'&&node.props.type==='checkbox').at(-1).props.onChange({target:{checked:true}});tree=render();}
const button=()=>nodes(tree,node=>node.type==='button'&&text(node)==='Registrar compra do XML')[0];
const original=invoiceXml().replace('Aparelhos de teste A','iPhone 13 128 GB - demonstracao').replace('Aparelho de teste B','iPhone 13 256 GB - demonstracao');
await upload(original);select(0,'pro');select(1,'max');confirm();
assert.equal(button().props.disabled,true);assert.match(text(tree),/Modelo diferente/);button().props.onClick();await flush();assert.equal(calls.length,0);checks++;
select(0,'base');confirm();assert.equal(button().props.disabled,true);checks++;
select(1,'base256');assert.equal(button().props.disabled,true);confirm();assert.equal(button().props.disabled,false);button().props.onClick();await flush();tree=render();assert.equal(calls.length,1);assert.deepEqual(calls[0][2].p_mappings.map(row=>row.product_id),['base','base256']);checks++;
calls=[];await upload(invoiceXml());select(0,'base');select(1,'base256');confirm();assert.equal(button().props.disabled,true);checks++;
for(let index=0;index<2;index++){nodes(tree,node=>node.type==='input'&&node.props.type==='checkbox')[index].props.onChange({target:{checked:true}});tree=render();}
confirm();assert.equal(button().props.disabled,false);checks++;
select(0,'pro');confirm();assert.equal(button().props.disabled,true);button().props.onClick();await flush();assert.equal(calls.length,0);checks++;
console.log(`Invoice model match checks passed (${checks} scenarios; exact model/variant/capacity, explicit unknown review, stale review invalidation and real importer save guards; no network).`);
