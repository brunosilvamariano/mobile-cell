import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import ts from 'typescript';

// Execute the same grouping implementation as the storefront, without network or a browser.
const moduleUrl = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const compile = source => ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
let modelsSource = fs.readFileSync('src/lib/product-models.ts','utf8');
for (const [variable,path] of [['details','model-details.json'],['colorImages','product-color-photos.json'],['watchFinishes','watch-finishes.json']]) {
  modelsSource = modelsSource.replace('import ' + variable + ' from "@/data/' + path + '";', 'const ' + variable + ' = ' + fs.readFileSync('src/data/' + path,'utf8') + ';');
}
const modelsUrl = moduleUrl(compile(modelsSource));
const models = await import(modelsUrl);
const moneyUrl = moduleUrl(compile(fs.readFileSync('src/lib/money-input.ts','utf8')));
const helperCode = compile(fs.readFileSync('src/features/admin/product-preview.ts','utf8'))
  .replace(/from (["'])@\/lib\/product-models\1/,'from ' + JSON.stringify(modelsUrl))
  .replace(/from (["'])@\/lib\/money-input\1/,'from ' + JSON.stringify(moneyUrl));
const {initialPreviewFields,buildProductPreview} = await import(moduleUrl(helperCode));
const storeId = '00000000-0000-4000-8000-000000000001', foreignStore = '00000000-0000-4000-8000-000000000002';
const saved = (overrides={}) => ({id:'sku128',store_id:storeId,name:'iPhone 13 · 128 GB',category:'Seminovo',photos:['/general.webp'],colors:['Azul','Rosa'],color_photos:{Azul:'/blue.webp'},description:'Aparelho revisado',price:190090,installment:18190,months:12,warranty:'3 meses de garantia',battery_health:89,cost:125000,stock:4,active:true,...overrides});
const base = (overrides={}) => ({id:'draft',storeId,category:'Seminovo',fields:initialPreviewFields(null),photos:[],colors:[],colorPhotos:{},...overrides});
let checks=0;
const test=(name,run)=>{try{run();checks++;}catch(error){error.message=name+': '+error.message;throw error;}};

test('new and edited form fields preserve real values without fabricated defaults',()=>{
  assert.deepEqual(initialPreviewFields(null),{name:'',price:'',installment:'',months:'12',warranty:'',battery_health:'',description:''});
  const fields=initialPreviewFields(saved());
  assert.deepEqual(fields,{name:'iPhone 13 · 128 GB',price:'1.900,90',installment:'181,90',months:'12',warranty:'3 meses de garantia',battery_health:'89',description:'Aparelho revisado'});
  assert.equal(initialPreviewFields(saved({category:'Lacrado',battery_health:100})).battery_health,'');
  assert.equal(initialPreviewFields(saved({price:null,installment:null,warranty:null,battery_health:0})).battery_health,'0');
  const blank=buildProductPreview(base());
  assert.equal(blank.product.name,'Nome do produto'); assert.equal(blank.product.price,null); assert.equal(blank.product.installment,null);
  assert.equal(blank.product.battery_health,null); assert.equal(blank.product.warranty,null); assert.deepEqual(blank.product.photos,[]); assert.deepEqual(blank.product.colors,[]);
});
test('live edits update the public preview and use storefront labels and pricing',()=>{
  const fields={...initialPreviewFields(saved()),name:'iPhone 13 Pro · 256 GB',price:'2499.99',installment:'208,33',months:'10',warranty:'  6 meses  ',battery_health:'93',description:'Descrição editada'};
  const {product,group}=buildProductPreview(base({fields,photos:['/new.webp'],colors:['Verde'],colorPhotos:{Verde:'/green.webp'}}));
  assert.equal(product.name,'iPhone 13 Pro · 256 GB'); assert.equal(group.name,models.modelName(product)); assert.equal(models.variantLabel(product),'256 GB');
  assert.equal(product.price,249999); assert.equal(product.installment,20833); assert.equal(product.months,10); assert.equal(product.warranty,'6 meses'); assert.equal(product.battery_health,93); assert.equal(product.description,'Descrição editada');
  assert.equal(models.batteryHealthLabel(product),'Saúde da bateria: 93%'); assert.deepEqual(product.photos,['/new.webp']);
  const changed=buildProductPreview(base({fields:{...fields,price:'2999.01',battery_health:'87'}}));
  assert.equal(changed.product.price,299901); assert.equal(changed.product.battery_health,87); assert.equal(product.price,249999,'previous previews remain immutable');
  const longName='Modelo '+ 'x'.repeat(170) + ' · 512 GB';
  assert.equal(buildProductPreview(base({fields:{...fields,name:longName}})).product.name,longName,'validation does not silently truncate names');
});
test('matching capacities group with the draft while inactive, foreign and obsolete versions are excluded',()=>{
  const edited=saved({active:false});
  const catalog=[edited,saved({id:'sku256',name:'iPhone 13 · 256 GB',price:220000}),saved({id:'inactive',name:'iPhone 13 · 512 GB',active:false}),saved({id:'foreign',name:'iPhone 13 · 1 TB',store_id:foreignStore}),saved({id:'new-condition',name:'iPhone 13 · 512 GB',category:'Lacrado'}),saved({id:'another-model',name:'iPhone 13 Pro · 128 GB'})];
  const {product,group}=buildProductPreview(base({id:edited.id,fields:{...initialPreviewFields(edited),price:'1950'}}),catalog);
  assert.deepEqual(group.variants.map(p=>p.id),['sku128','sku256']); assert.equal(group.variants[0],product); assert.equal(product.price,195000);
  assert.equal(group.slug,models.productSlug(product)); assert.equal(group.category,'Seminovo');
  const renamed=buildProductPreview(base({id:edited.id,fields:{...initialPreviewFields(edited),name:'iPhone 14 · 128 GB'}}),catalog);
  assert.deepEqual(renamed.group.variants.map(p=>p.id),['sku128'],'editing the model moves its preview to the correct group');
});
test('neither the draft nor peer public DTOs expose internal inventory or tenant fields',()=>{
  const {product,group}=buildProductPreview(base({fields:initialPreviewFields(saved())}),[saved({id:'peer',name:'iPhone 13 · 256 GB'})]);
  for (const dto of [product,...group.variants]) for (const privateField of ['cost','stock','store_id','active']) assert.equal(Object.hasOwn(dto,privateField),false,privateField+' must stay private');
});
test('blank, malformed, negative and zero prices stay under consultation without NaN or fake zero',()=>{
  for (const value of ['', ' ', '-', '-1', '-0', '0', '0.00', '0,00', 'NaN', 'Infinity', 'abc', '0x10', '1e3', '1.000','99999999999999999999999999999999','0.001']) {
    const {product}=buildProductPreview(base({fields:{...initialPreviewFields(null),price:value,installment:value}}));
    assert.equal(product.price,null,JSON.stringify(value)); assert.equal(product.installment,null,JSON.stringify(value));
  }
  assert.equal(buildProductPreview(base({fields:{...initialPreviewFields(null),price:'0.01'}})).product.price,1);
});

test('Brazilian formatted prices match exact saved centavos in the live preview',()=>{
  const draft=buildProductPreview(base({fields:{...initialPreviewFields(saved()),price:'R$ 2.499,29',installment:'208,33'}}));
  assert.equal(draft.product.price,249929); assert.equal(draft.product.installment,20833);
  const reopened=buildProductPreview(base({fields:initialPreviewFields(saved())}));
  assert.equal(reopened.product.price,190090); assert.equal(reopened.product.installment,18190);
});
test('months and used-device battery obey bounds without treating an empty string as zero',()=>{
  const fields=initialPreviewFields(null);
  for (const value of ['', '0', '-1', '49', '12.5', 'NaN', 'Infinity']) assert.equal(buildProductPreview(base({fields:{...fields,months:value}})).product.months,12);
  for (const value of ['1','48']) assert.equal(buildProductPreview(base({fields:{...fields,months:value}})).product.months,Number(value));
  for (const value of ['', ' ', '-1', '101', '89.5', 'NaN', 'Infinity']) assert.equal(buildProductPreview(base({fields:{...fields,battery_health:value}})).product.battery_health,null);
  for (const value of ['0','89','100']) assert.equal(buildProductPreview(base({fields:{...fields,battery_health:value}})).product.battery_health,Number(value));
  for (const category of ['Lacrado','Apple Watch']) assert.equal(buildProductPreview(base({category,fields:{...fields,battery_health:'100'}})).product.battery_health,null);
});
test('color overrides follow offered colors and never insert model or fallback photos',()=>{
  const photos=['/front.webp','/back.webp'], colors=['Azul'];
  const colorPhotos={Azul:'/custom-blue.webp',Rosa:'/removed-pink.webp'};
  const {product}=buildProductPreview(base({fields:initialPreviewFields(saved()),photos,colors,colorPhotos}));
  assert.deepEqual(product.photos,photos); assert.deepEqual(product.colors,colors); assert.deepEqual(product.color_photos,{Azul:'/custom-blue.webp'});
  assert.deepEqual(models.photosForColor(product,'Azul'),['/custom-blue.webp']); assert.deepEqual(models.photosForColor(product,'Sem preferência'),photos);
  product.photos.push('/preview-only.webp'); product.colors.push('Verde'); product.color_photos.Azul='/preview-only.webp';
  assert.deepEqual(photos,['/front.webp','/back.webp']); assert.deepEqual(colors,['Azul']); assert.equal(colorPhotos.Azul,'/custom-blue.webp');
  const empty=buildProductPreview(base({fields:initialPreviewFields(saved()),photos:[],colors:[],colorPhotos}));
  assert.deepEqual(empty.product.photos,[]); assert.deepEqual(empty.product.colors,[]); assert.deepEqual(empty.product.color_photos,{});
});

// Render the real shared card and its real store/cart providers. Only Next navigation
// is inert; SSR never runs browser effects, storage, uploads or network requests.
const require = createRequire(import.meta.url), modules = new Map();
function load(filename) {
  if (modules.has(filename)) return modules.get(filename).exports;
  if (filename.endsWith('.json')) return JSON.parse(fs.readFileSync(filename,'utf8'));
  const module={exports:{}}; modules.set(filename,module);
  const code=ts.transpileModule(fs.readFileSync(filename,'utf8'),{fileName:filename,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
  const scopedRequire=name=>{
    if(name.endsWith('.css')) return {};
    if(name==='next/link') return {__esModule:true,default:({href,onNavigate:_onNavigate,...props})=>React.createElement('a',{...props,href:typeof href==='string'?href:href.pathname}),useLinkStatus:()=>({pending:false})};
    if(name==='next/navigation') return {useRouter:()=>({push(){}})};
    if(!name.startsWith('@/')&&!name.startsWith('.')) return require(name);
    const base=name.startsWith('@/')?path.resolve('src',name.slice(2)):path.resolve(path.dirname(filename),name);
    const resolved=[base,base+'.tsx',base+'.ts',base+'.json'].find(file=>fs.existsSync(file)&&fs.statSync(file).isFile());
    if(!resolved) throw new Error('Cannot resolve '+name);
    return load(resolved);
  };
  new Function('require','module','exports',code)(scopedRequire,module,module.exports);
  return module.exports;
}
const {StoreProvider}=load(path.resolve('src/components/store/StoreProvider.tsx'));
const {CartProvider}=load(path.resolve('src/components/cart/CartProvider.tsx'));
const {ProductCard}=load(path.resolve('src/components/catalog/ProductCard.tsx'));
const {ProductDetails}=load(path.resolve('src/components/catalog/ProductDetails.tsx'));
const store={id:storeId,name:'Loja da prévia',slug:'loja-da-previa',domain:'preview.example.test',logoPath:null,logoUrl:'/store-placeholder.svg',iconUrl:'/store-placeholder.svg',phone:'5511999991234',instagram:'',directions:'',googleReviews:'',address:'',city:'',hours:'',email:'',isLegacy:false};
function renderCard(group,props={}) {
  return renderToStaticMarkup(React.createElement(StoreProvider,{store},React.createElement(CartProvider,null,React.createElement(ProductCard,{group,ready:true,onAdd(){throw new Error('SSR must never add a product');},...props}))));
}
function renderDetails(group,props={}) {
  return renderToStaticMarkup(React.createElement(StoreProvider,{store},React.createElement(ProductDetails,{group,ready:true,onAdd(){throw new Error('SSR must never add a product');},...props})));
}
const text=html=>html.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
const payment=html=>html.match(/<div class="product-payment"[\s\S]*?<\/div>[\s\S]*?<\/div>/)?.[0];

test('shared preview selects the edited variant over a cheaper peer and displays its live commercial details',()=>{
  const draft=buildProductPreview(base({id:'edited-256',fields:{...initialPreviewFields(saved()),name:'iPhone 13 · 256 GB',price:'3499.95',installment:'399.90',months:'8',warranty:'12 meses de garantia editada',battery_health:'94'},photos:['/draft-main.webp'],colors:['Rosa'],colorPhotos:{Rosa:'/draft-pink.webp'}}),[saved({id:'cheaper-128',price:90000,cost:7777731,stock:9876})]);
  const html=renderCard(draft.group,{preview:true,initialVariantId:draft.product.id,initialColor:'Rosa'});
  assert.match(html,/data-variant-label="256 GB"[^>]*aria-pressed="true"/);
  assert.match(html,/data-variant-label="128 GB"[^>]*aria-pressed="false"/);
  assert.match(html,/<img[^>]*src="\/draft-pink\.webp"[^>]*loading="eager"/);
  assert.match(html,/aria-label="Rosa"[^>]*aria-pressed="true"/);
  const content=text(html);
  assert.match(content,/R\$ 3\.499,95/); assert.match(content,/à vista/); assert.match(content,/8× de R\$ 399,90/);
  assert.match(content,/Saúde da bateria: 94%/); assert.match(content,/12 meses de garantia editada/);
  assert.match(content,/Adicionar ao carrinho/);
  assert.doesNotMatch(html,/<a\b[^>]*href=|7777731|9876|store_id|unit_cost|cost=/);
  assert.ok(payment(html),'the preview contains the real payment section');
  assert.equal(payment(html),payment(renderCard(draft.group,{initialVariantId:draft.product.id,initialColor:'Rosa'})),'public and preview use the identical payment markup for the same selected product');
});
test('public shared card keeps its real product navigation and usual cheapest starting variant',()=>{
  const draft=buildProductPreview(base({id:'edited-256',fields:{...initialPreviewFields(saved()),name:'iPhone 13 · 256 GB',price:'3499.95'},photos:['/draft-main.webp']}),[saved({id:'cheaper-128',price:90000})]);
  const html=renderCard(draft.group);
  assert.match(html,/href="\/produtos\/iphone-13-seminovo\?variante=cheaper-128"/);
  assert.match(html,/data-variant-label="128 GB"[^>]*aria-pressed="true"/);
  assert.match(html,/<img[^>]*src="\/general\.webp"[^>]*loading="lazy"/);
  assert.match(text(html),/R\$ 900,00/);
});
test('new blank draft renders an honest placeholder and no links even when store consultation is configured',()=>{
  const draft=buildProductPreview(base());
  const html=renderCard(draft.group,{preview:true,initialVariantId:draft.product.id});
  assert.match(text(html),/Nome do produto/); assert.match(text(html),/Adicione a foto do produto/);
  assert.match(text(html),/Sob consulta/); assert.match(text(html),/Consultar saúde da bateria/);
  assert.match(text(html),/Consultar valor/); assert.doesNotMatch(html,/href=|<img|R\$|product-warranty|class="installments"/);
  const publicHtml=renderCard(draft.group);
  assert.match(publicHtml,/href="https:\/\/wa\.me\/5511999991234\?text=/,'public consultation remains a real store link');
});
test('watch preview shows the selected band photograph, installments and warranty without used-phone battery fields',()=>{
  const draft=buildProductPreview(base({category:'Apple Watch',fields:{...initialPreviewFields(null),name:'Apple Watch Series 10 · 46 mm GPS',price:'3899',installment:'389.90',months:'10',warranty:'1 ano de garantia',battery_health:'100'},photos:['/watch-main.webp'],colors:['Azul'],colorPhotos:{Azul:'/own-blue-band.webp'}}));
  const html=renderCard(draft.group,{preview:true,initialVariantId:draft.product.id,initialColor:'Azul'});
  assert.match(html,/src="\/own-blue-band\.webp"/); assert.match(html,/aria-label="Azul"[^>]*aria-pressed="true"/);
  assert.match(text(html),/Cor da pulseira/); assert.match(text(html),/10× de R\$ 389,90/); assert.match(text(html),/sem juros/); assert.match(text(html),/1 ano de garantia/);
  assert.doesNotMatch(html,/<a\b[^>]*href=|Saúde da bateria|Consultar saúde da bateria/);
});

test('details preview renders the registered description as escaped text with paragraphs, selected capacity and exact photo',()=>{
  const description='Aparelho revisado.\nBateria verificada: 94%.\n<script>alert("draft")</script>';
  const draft=buildProductPreview(base({id:'edited-256',fields:{...initialPreviewFields(saved()),name:'iPhone 13 · 256 GB',price:'3499.95',installment:'399.90',months:'8',warranty:'12 meses de garantia editada',battery_health:'94',description},photos:['/draft-main.webp'],colors:['Rosa'],colorPhotos:{Rosa:'/draft-pink.webp'}}),[saved({id:'cheaper-128',price:90000,cost:7777731,stock:9876,description:'Texto da outra capacidade'})]);
  const html=renderDetails(draft.group,{preview:true,initialVariant:draft.product.id,initialColor:'Rosa'});
  assert.match(html,/Descrição do produto/); assert.match(html,/Aparelho revisado\.\nBateria verificada: 94%\./);
  assert.match(html,/&lt;script&gt;/); assert.doesNotMatch(html,/<script\b|Texto da outra capacidade|7777731|9876|href=/);
  assert.match(html,/src="\/draft-pink\.webp"/); assert.match(text(html),/R\$ 3\.499,95/); assert.match(text(html),/8× de R\$ 399,90/);
  assert.match(html,/<button[^>]*aria-pressed="true"[^>]*><strong>256 GB<\/strong>/);
  assert.match(text(html),/Saúde da bateria: 94%/); assert.match(text(html),/Loja da prévia/);
});

test('public and preview details share description, pricing and specification markup while preview navigation stays inert',()=>{
  const draft=buildProductPreview(base({fields:initialPreviewFields(saved())}));
  const live=renderDetails(draft.group,{initialVariant:draft.product.id}), preview=renderDetails(draft.group,{preview:true,initialVariant:draft.product.id});
  for(const klass of ['product-detail-description','detail-pricing']){
    const pattern=new RegExp('<(?:section|div) class="'+klass+'"[\\s\\S]*?<\\/(?:section|div)>');
    assert.equal(preview.match(pattern)?.[0],live.match(pattern)?.[0],klass+' should be the same real component markup');
  }
  assert.match(live,/href="\/#catalogo"/); assert.match(live,/Especificações do fabricante/);
  assert.doesNotMatch(preview,/href=/); assert.match(preview,/Especificações do fabricante/);
});

test('blank details draft shows a photo placeholder and fallback introduction, never an empty image URL or zero price',()=>{
  const draft=buildProductPreview(base());
  const html=renderDetails(draft.group,{preview:true,initialVariant:draft.product.id});
  assert.match(text(html),/Adicione a foto do produto/); assert.match(text(html),/Valor sob consulta/);
  assert.match(text(html),/Design que encanta/); assert.doesNotMatch(html,/<img|href=|product-detail-description|R\$/);
  const whitespace=buildProductPreview(base({fields:{...initialPreviewFields(null),description:' \n  '}}));
  assert.doesNotMatch(renderDetails(whitespace.group,{preview:true}),/product-detail-description/);
});

test('used watch details keep custom description without inventing phone battery information',()=>{
  const draft=buildProductPreview(base({category:'Apple Watch',fields:{...initialPreviewFields(null),name:'Apple Watch Series 10 · 46 mm GPS',description:'Pulseira azul e caixa revisada.',price:'3899',battery_health:'100'},photos:['/watch-main.webp'],colors:['Azul'],colorPhotos:{Azul:'/own-blue-band.webp'}}));
  const html=renderDetails(draft.group,{preview:true,initialVariant:draft.product.id,initialColor:'Azul'});
  assert.match(text(html),/Pulseira azul e caixa revisada/); assert.match(html,/src="\/own-blue-band\.webp"/);
  assert.match(text(html),/46 mm GPS/); assert.doesNotMatch(html,/Saúde da bateria|href=/);
});

console.log(`Product preview checks passed (${checks} scenarios; real grouping, shared-card and shared-details SSR, no network).`);
