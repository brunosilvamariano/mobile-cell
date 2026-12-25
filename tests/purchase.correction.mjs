import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import React from 'react';
import ts from 'typescript';
const require=createRequire(import.meta.url),cache=new Map();let active;
const hooks={...React,useState(initial){const owner=active,index=owner.cursor++;if(!(index in owner.cells))owner.cells[index]=typeof initial==='function'?initial():initial;return[owner.cells[index],value=>{owner.cells[index]=typeof value==='function'?value(owner.cells[index]):value;}];},useRef(initial){const owner=active,index=owner.cursor++;if(!(index in owner.cells))owner.cells[index]={current:initial};return owner.cells[index];}};
const Select=function Select(){return null;};
function load(file){file=path.resolve(file);if(!path.extname(file))file+='.ts';if(cache.has(file))return cache.get(file).exports;const m={exports:{}};cache.set(file,m);const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{fileName:file,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;new Function('require','module','exports',code)(name=>name==='react'?hooks:name.endsWith('AdminSelect')?Select:name.startsWith('.')?load(path.resolve(path.dirname(file),name)):require(name),m,m.exports);return m.exports;}
const {purchaseCorrectionRows:rows,correctionStockPreview:preview}=load('src/features/admin/operations/purchase-correction.ts');
const Correction=load('src/features/admin/operations/PurchaseProductCorrection.tsx').default;
const store='store-a',ticket='ticket-a';
const detail={ticket:{id:ticket,store_id:store,products_revision:2},items:[{id:'b',product_id:'pro',name:'iPhone 13 Pro · 128 GB',quantity:2,unit_amount:180000},{id:'a',product_id:'max',name:'iPhone 13 Pro Max · 256 GB',quantity:1,unit_amount:220000}],invoice:{mappings:[{line:1,product_id:'pro',stock_quantity:2},{line:2,product_id:'max',stock_quantity:1}],document:{items:[{line:1,name:'iPhone 13 128 GB',product_total:360000},{line:2,name:'iPhone 13 256 GB',product_total:220000}]}}};
const products=[['pro','iPhone 13 Pro · 128 GB',2],['max','iPhone 13 Pro Max · 256 GB',1],['base','iPhone 13 · 128 GB',0],['base256','iPhone 13 · 256 GB',0]].map(([id,name,stock])=>({id,name,stock,store_id:store,category:'Seminovo'}));
let checks=0;
assert.deepEqual(rows(detail).map(row=>row.invoice_line),[1,2]);checks++;
assert.deepEqual(rows({...detail,invoice:null}).map(row=>row.invoice_line),[null,null]);checks++;
assert.throws(()=>rows({...detail,items:detail.items.slice(1)}),/conferem/);checks++;
const identical=structuredClone(detail);identical.items=Array.from({length:2},(_,i)=>({...detail.items[0],id:String(i)}));identical.invoice.mappings=[{line:1,product_id:'pro',stock_quantity:2},{line:2,product_id:'pro',stock_quantity:2}];identical.invoice.document.items[1].product_total=360000;
assert.deepEqual(rows(identical).map(row=>row.invoice_line),[1,2]);checks++;
const targetRows=rows(detail).map(row=>({...row,product_id:row.from_product_id==='pro'?'base':'base256'}));
assert.equal(preview(targetRows,products).reduce((sum,row)=>sum+row.delta,0),0);checks++;
assert.deepEqual(preview(targetRows,products).map(row=>row.after),[0,2,0,1]);checks++;
assert.equal(preview([{from_product_id:'pro',product_id:'base',quantity:2},{from_product_id:'base',product_id:'pro',quantity:2}],products).length,0);checks++;
function nodes(root,predicate){if(!root||typeof root!=='object')return[];return[...(predicate(root)?[root]:[]),...React.Children.toArray(root.props?.children).flatMap(child=>nodes(child,predicate))];}
function text(root){return typeof root==='string'||typeof root==='number'?String(root):root&&typeof root==='object'?React.Children.toArray(root.props?.children).map(text).join(''):'';}
let calls=[];const props={detail,products,busy:false,onCancel(){},async onSubmit(input){calls.push(structuredClone(input));}};
let owner,tree;
function mount(overrides={}){Object.assign(props,{detail,products,busy:false},overrides);owner={cells:[],cursor:0};render();}
function render(){active=owner;owner.cursor=0;tree=Correction(props);}
function select(index,id){nodes(tree,node=>node.type===Select)[index].props.onChange({target:{value:id}});render();}
function reason(value='Vínculo errado conferido com a nota'){nodes(tree,node=>node.type==='textarea')[0].props.onChange({target:{value}});render();}
function confirm(){nodes(tree,node=>node.type==='input'&&node.props.type==='checkbox').at(-1).props.onChange({target:{checked:true}});render();}
const button=()=>nodes(tree,node=>node.type==='button'&&node.props.type==='submit')[0];
async function submit(){await tree.props.onSubmit({preventDefault(){}});render();}
mount();reason();confirm();assert.equal(button().props.disabled,true);await submit();assert.equal(calls.length,0);checks++;
select(0,'base');reason();confirm();assert.equal(button().props.disabled,false);await submit();assert.equal(calls.length,1);assert.equal(calls[0].p_expected_revision,2);assert.deepEqual(calls[0].p_items.map(row=>row.product_id),['base','max']);checks++;
await submit();assert.equal(calls[0].p_request_id,calls[1].p_request_id,'same payload retains retry key');checks++;
select(1,'base256');assert.equal(button().props.disabled,true);confirm();await submit();assert.notEqual(calls[2].p_request_id,calls[1].p_request_id,'changed payload uses fresh retry key');checks++;
select(0,'base256');confirm();assert.equal(button().props.disabled,true);assert.match(text(tree),/Capacidade ou tamanho diferente/);const before=calls.length;await submit();assert.equal(calls.length,before);checks++;
mount({products:products.map(product=>product.id==='pro'?{...product,stock:0}:product)});select(0,'base');reason();confirm();assert.equal(button().props.disabled,true);assert.match(text(tree),/Falta estoque/);checks++;
mount({products:[...products,{id:'foreign',store_id:'other',name:'Outra loja',stock:9}]});assert.ok(!text(tree).includes('Outra loja'));checks++;
const unknown=structuredClone(detail);unknown.invoice.document.items[0].name='APARELHO REFERENCIA X';mount({detail:unknown});select(0,'base');reason();confirm();assert.equal(button().props.disabled,true);checks++;
nodes(tree,node=>node.type==='input'&&node.props.type==='checkbox')[0].props.onChange({target:{checked:true}});render();confirm();assert.equal(button().props.disabled,false);checks++;
select(0,'base256');confirm();assert.equal(button().props.disabled,true,'changing product clears manual review');checks++;
mount({busy:true});reason();select(0,'base');confirm();assert.equal(button().props.disabled,true);const prior=calls.length;await submit();assert.equal(calls.length,prior);checks++;
console.log(`Purchase correction checks passed (${checks} scenarios; historical invoice pairing, conserved stock, real form guards, manual review and stable retry keys; no network).`);
