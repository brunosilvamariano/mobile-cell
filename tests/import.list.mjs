import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url),cache=new Map();
function load(file){
 file=path.resolve(file);if(!path.extname(file))file+='.ts';
 if(cache.has(file))return cache.get(file).exports;
 if(file.endsWith('.json'))return JSON.parse(fs.readFileSync(file,'utf8'));
 const module={exports:{}};cache.set(file,module);
 const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
 new Function('require','module','exports',code)(specifier=>specifier.startsWith('@/')?load(path.join('src',specifier.slice(2))):specifier.startsWith('.')?load(path.join(path.dirname(file),specifier)):require(specifier),module,module.exports);
 return module.exports;
}
const {parseWhatsAppList:parse,importProduct:product,importDuplicate:duplicate,importModels}=load('src/features/admin/import-list.ts');
const store='00000000-0000-4000-8000-000000000001';
let checks=0;function check(fn){fn();checks++;}
check(()=>{
 const result=parse('🔥 LACRADOS\n*iPhone 16 128GB Azul* — R$ 4.499,00\nSEMINOVOS\niPhone 13 256 GB Meia-noite - 2699');
 assert.equal(result.items.length,2);assert.equal(result.items[0].price,'4.499,00');assert.equal(result.items[1].condition,'Seminovo');assert.deepEqual(result.items[1].colors,['Meia-noite']);
 const p=product(result.items[1],store,'new-id');assert.equal(p.price,269900);assert.equal(p.active,false);assert.equal(p.stock,0);assert.equal(p.cost,0);assert.equal(p.battery_health,null);assert.equal(p.installment,null);assert.match(p.photos[0],/iphone-13-midnight/);
});
check(()=>{const r=parse('Seminovos\niPhone 13\n128 GB - R$ 2.000\n256 GB - R$ 2.300');assert.equal(r.items.length,2);assert.equal(r.items[1].model,'iPhone 13');assert.equal(product(r.items[0],store,'1').price,200000);});
check(()=>{const r=parse('Lacrado\niPhone 13 128GB R$ 2.000,00 / 256GB R$ 2.300,00');assert.equal(r.items.length,2);assert.equal(product(r.items[1],store,'1').price,230000);});
check(()=>{const r=parse('iPhone 13 Pro Max 256 GB 3.200,50 Seminovo');assert.equal(r.items[0].model,'iPhone 13 Pro Max');assert.equal(product(r.items[0],store,'1').price,320050);});
check(()=>{const r=parse('iPhone 13 128 GB 12x de R$ 200,00 Seminovo');assert.equal(r.items[0].price,'');assert.match(r.items[0].warning,/ambíguo/);assert.throws(()=>product(r.items[0],store,'1'));});
check(()=>{const r=parse('iPhone 13 128GB à vista R$ 2.000 ou R$ 2.500 no cartão Seminovo');assert.equal(r.items[0].price,'');});
check(()=>{const r=parse('iPhone 13 128 GB R$ 2.000,00');assert.equal(r.items[0].condition,'');assert.throws(()=>product(r.items[0],store,'1'),/condição/);});
check(()=>{const r=parse('iPhone 17 128GB Lacrado R$ 5.000');assert.throws(()=>product(r.items[0],store,'1'),/Modelo sem foto/);});
check(()=>{const r=parse('iPhone 13 128GB Lacrado R$ 2.000,00');r.items[0].colors=['Titânio deserto'];assert.throws(()=>product(r.items[0],store,'1'),/cor sem foto/);});
check(()=>{const r=parse('Apple Watch SE 2 44 mm GPS Estelar R$ 2.399,00');assert.equal(r.items[0].condition,'Apple Watch');assert.equal(r.items[0].model,'Apple Watch SE 2');assert.equal(product(r.items[0],store,'1').name,'Apple Watch SE 2 · 44 mm GPS');});
check(()=>{const r=parse('iPhone 13 128 GB Meia-noite R$ 2.000,00 Seminovo');const p=product(r.items[0],store,'1');assert.equal(duplicate(p,[{...p,id:'other'}]),true);assert.equal(duplicate(p,[{...p,store_id:'other'}]),false);});
check(()=>{const r=parse('LACRADOS\niPhone 13 128GB R$ 2000\nSamsung qualquer modelo R$ 1000\nEntrega a combinar');assert.equal(r.unmatched.length,2);assert.match(r.unmatched[0],/Samsung/);});
check(()=>{const r=parse('LACRADOS\niPhone 13 128GB R$ 2000\nSamsung Galaxy 256GB R$ 1500');assert.equal(r.items.length,1);assert.equal(r.unmatched.length,1);});
check(()=>{const r=parse('LACRADOS\niPhone 13 128GB R$ 2000\nSamsung Galaxy\n256GB R$ 1500');assert.equal(r.items.length,1);assert.equal(r.unmatched.length,2);});
check(()=>{const r=parse('iPhone 13 R$ 512,00 Lacrado');assert.equal(r.items[0].capacity,'');assert.equal(r.items[0].price,'512,00');});
check(()=>{assert.throws(()=>parse(' '));assert.throws(()=>parse('x'.repeat(12001)));assert.throws(()=>parse(Array(26).fill('iPhone 13 128GB R$ 2000 Lacrado').join('\n')),/25/);});
check(()=>{for(const model of importModels){const r={model,capacity:model.startsWith('Apple Watch')?'44 mm GPS':'128 GB',condition:model.startsWith('Apple Watch')?'Apple Watch':'Lacrado',price:'2.000,00',colors:[],warning:'',source:model};const p=product(r,store,'1');assert.ok(fs.existsSync(path.join('public',p.photos[0])));}});
console.log(`Import list checks passed (${checks} scenarios; local parsing, exact models/photos, ambiguous prices, drafts, duplicates and limits; no network).`);
