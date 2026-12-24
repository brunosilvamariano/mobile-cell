import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import React from 'react';
import ts from 'typescript';

// Drive the real ProductEditor handlers across renders. Only browser shells,
// React's scheduler/effects and external mutations are inert; pricing and preview
// helpers are production code. No network, credentials or database writes.
const require = createRequire(import.meta.url), cache = new Map();
const STORE = '00000000-0000-4000-8000-000000000001';
let active, mutations = [], saved = 0, closed = 0, uploads = [];
const localStorage = { storage: { from(bucket) {
  assert.equal(bucket, 'product-images');
  return {
    async upload(key, file, options) { uploads.push({ key, type: file.type, options }); return { error: null }; },
    getPublicUrl(key) { return { data: { publicUrl: 'https://storage.example.test/' + key } }; },
  };
} } };
const hooks = { ...React,
  useState(initial) {
    const owner = active, index = owner.cursor++;
    if (!(index in owner.cells)) owner.cells[index] = typeof initial === 'function' ? initial() : initial;
    return [owner.cells[index], value => { owner.cells[index] = typeof value === 'function' ? value(owner.cells[index]) : value; }];
  },
  useRef(initial) {
    const owner = active, index = owner.cursor++;
    if (!(index in owner.cells)) owner.cells[index] = { current: initial };
    return owner.cells[index];
  },
  useEffect() {},
};
const inert = new Map();
for (const name of ['AdminSelect', 'AdminMoneyInput', 'AdminDrawerHeader', 'AdminImageUpload', 'AdminIcon', 'AdminDialog', 'ProductCardPreview']) inert.set(name, function InertComponent() { return null; });
function load(filename) {
  if (cache.has(filename)) return cache.get(filename).exports;
  if (filename.endsWith('.json')) return JSON.parse(fs.readFileSync(filename, 'utf8'));
  const module = { exports: {} }; cache.set(filename, module);
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { fileName: filename, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const scopedRequire = name => {
    if (name === 'react') return hooks;
    if (name.endsWith('.css')) return {};
    if (name === '@/components/store/StoreProvider') return { useStore: () => ({ id: STORE }) };
    if (name === '@/lib/supabase/browser') return { getSupabase(store) { assert.equal(store, STORE); return localStorage; } };
    if (name === './service') return { mutate: async (...args) => { mutations.push(structuredClone(args)); } };
    if (name.startsWith('./') && inert.has(name.slice(2))) return inert.get(name.slice(2));
    if (!name.startsWith('@/') && !name.startsWith('.')) return require(name);
    const base = name.startsWith('@/') ? path.resolve('src', name.slice(2)) : path.resolve(path.dirname(filename), name);
    const resolved = [base, base + '.tsx', base + '.ts', base + '.json'].find(file => fs.existsSync(file) && fs.statSync(file).isFile());
    assert.ok(resolved, 'Cannot resolve ' + name);
    return load(resolved);
  };
  new Function('require', 'module', 'exports', code)(scopedRequire, module, module.exports);
  return module.exports;
}
const ProductEditor = load(path.resolve('src/features/admin/ProductEditor.tsx')).default;
const product = overrides => ({ store_id: STORE, id: 'calculation-test-phone', name: 'iPhone 13 · 128 GB', category: 'Seminovo', photos: ['/test-device.webp'], colors: ['Azul'], color_photos: { Azul: '/test-blue.webp' }, description: 'Aparelho revisado', battery_health: 89, price: 100000, cost: 60000, installment: 39999, months: 3, warranty: '3 meses de garantia', stock: 6, active: true, ...overrides });
function nodes(root, predicate) {
  if (!root || typeof root !== 'object') return [];
  return [...(predicate(root) ? [root] : []), ...React.Children.toArray(root.props?.children).flatMap(child => nodes(child, predicate))];
}
function mount(current = null, catalog = current ? [current] : []) {
  const owner = { cells: [], cursor: 0, tree: null };
  owner.render = () => {
    owner.cursor = 0; active = owner;
    owner.tree = ProductEditor({ product: current, catalog, onClose() { closed++; }, async onSaved() { saved++; } });
    active = null;
    return owner;
  };
  owner.input = name => nodes(owner.tree, node => node.props?.name === name)[0];
  owner.mode = label => nodes(owner.tree, node => node.type === 'button' && node.props.children === label)[0];
  owner.change = (name, value) => {
    const field = owner.input(name); assert.ok(field, 'Missing ' + name);
    if (field.type === inert.get('AdminMoneyInput')) field.props.onValueChange(value);
    else field.props.onChange({ target: { value } });
    return owner.render();
  };
  owner.selectMode = label => { const button = owner.mode(label); assert.ok(button); button.props.onClick(); return owner.render(); };
  owner.capacity = label => nodes(owner.tree, node => node.type === 'button' && ['Selecionar '+label, 'Desmarcar '+label].includes(node.props['aria-label']))[0];
  owner.toggle = label => { const button=owner.capacity(label); assert.ok(button, 'Missing capacity '+label); assert.equal(button.props.disabled, false); button.props.onClick(); return owner.render(); };
  owner.tab = label => nodes(owner.tree, node => node.props?.role === 'tab' && node.props.children[0].props.children === label)[0];
  owner.selectVersion = label => { const button=owner.tab(label); assert.ok(button, 'Missing selected version '+label); button.props.onClick(); return owner.render(); };
  owner.previewGroup = () => nodes(owner.tree, node => node.type === inert.get('ProductCardPreview'))[0].props.group;
  owner.custom = label => {
    const input=nodes(owner.tree,node=>node.props?.['aria-label']==='Outra capacidade ou versão')[0];
    input.props.onChange({target:{value:label}}); owner.render();
    nodes(owner.tree,node=>node.type==='button'&&node.props.children==='Adicionar versão')[0].props.onClick();
    return owner.render();
  };
  owner.values = overrides => {
    const fields=['name','category','description','battery_health','price','cost','installment','months','warranty','card_fee_rate','card_fee_payer'];
    return {...Object.fromEntries(fields.map(name=>[name,owner.input(name)?.props.value??''])),active:owner.input('active').props.checked?'on':null,...overrides};
  };
  owner.preview = () => nodes(owner.tree, node => node.type === inert.get('ProductCardPreview'))[0].props.group.variants.find(row => row.id === nodes(owner.tree, node => node.type === inert.get('ProductCardPreview'))[0].props.productId);
  owner.upload = async () => {
    const button = nodes(owner.tree, node => node.type === inert.get('AdminImageUpload') && node.props.label === 'Adicionar foto')[0];
    assert.ok(button); const previous = uploads.length;
    button.props.onFile(new Blob(['local-image'], { type: 'image/png' }));
    await new Promise(resolve => setImmediate(resolve));
    owner.render();
    assert.equal(uploads.length, previous + 1, 'real upload handler validates dimensions and calls only the in-memory storage stub');
    assert.match(owner.preview().photos.at(-1), /^https:\/\/storage\.example\.test\//);
    return owner;
  };
  owner.estimate = () => {
    const summary = nodes(owner.tree, node => node.type === 'dl' && node.props.className === 'product-fee-estimate')[0];
    return nodes(summary, node => node.type === 'dd').map(node => String(node.props.children).replace(/\s/g, ''));
  };
  owner.submit = async (values, ensurePhoto = true) => {
    if (ensurePhoto && !owner.preview().photos.length) await owner.upload();
    mutations = []; saved = 0; closed = 0;
    const form = nodes(owner.tree, node => node.type === 'form')[0];
    await form.props.onSubmit({ preventDefault() {}, currentTarget: values });
    owner.render();
  };
  return owner.render();
}
const formValues = overrides => ({ name: 'iPhone 13 · 128 GB', category: 'Seminovo', description: 'Teste de cálculo', battery_health: '89', price: '1.000,00', cost: '600,00', installment: '999,00', months: '3', warranty: '3 meses de garantia', active: 'on', ...overrides });
const OriginalFormData = globalThis.FormData, OriginalImage = globalThis.Image;
globalThis.Image = class {
  naturalWidth = 1000; naturalHeight = 1000;
  set src(value) { assert.match(value, /^blob:/); queueMicrotask(() => this.onload()); }
};
globalThis.FormData = class { constructor(values) { this.values = values; } get(name) { return this.values[name] ?? null; } };
let scenarios = 0;
async function test(name, run) { try { await run(); scenarios++; } catch (error) { error.message = name + ': ' + error.message; throw error; } }
try {
  await test('new products derive the automatic field and public preview from price and count', () => {
    const owner = mount();
    assert.equal(owner.mode('Automático').props['aria-pressed'], true);
    assert.equal(owner.input('installment').props.readOnly, true);
    assert.equal(owner.input('installment').props.value, '');
    owner.change('price', '1.000,00').change('months', '3');
    assert.equal(owner.input('installment').props.value, '333,34');
    assert.deepEqual([owner.preview().price, owner.preview().months, owner.preview().installment], [100000, 3, 33334]);
    owner.change('price', '900').change('cost', '700,00');
    assert.equal(owner.input('installment').props.value, '300,00', 'cost does not determine the installment');
    assert.equal(owner.preview().installment, 30000);
    owner.input('installment').props.onValueChange('999,00'); owner.render();
    assert.equal(owner.mode('Automático').props['aria-pressed'], true, 'automatic-field blur callbacks cannot change mode');
    assert.equal(owner.input('installment').props.value, '300,00');
    for (const key of ['cost', 'stock', 'store_id', 'card_fee_bps', 'card_fee_payer', 'installment_mode']) assert.equal(Object.hasOwn(owner.preview(), key), false);
  });
  await test('the first manual edit starts from the calculation and stays fixed as price/count change', () => {
    const owner = mount().change('price', '1.000,00').change('months', '3');
    const automaticKey = owner.input('installment').key;
    owner.selectMode('Manual');
    assert.equal(owner.input('installment').props.value, '333,34');
    assert.equal(owner.input('installment').props.readOnly, false);
    assert.notEqual(owner.input('installment').key, automaticKey, 'mode changes reset old field validity');
    owner.change('installment', '350,25').change('price', '1.200,00').change('months', '4');
    assert.equal(owner.input('installment').props.value, '350,25');
    assert.deepEqual([owner.preview().months, owner.preview().installment], [4, 35025]);
  });
  await test('mode changes retain customized and intentionally empty manual drafts', () => {
    const owner = mount().change('price', '1.000,00').change('months', '3').selectMode('Manual').change('installment', '350,25');
    owner.selectMode('Automático'); assert.equal(owner.input('installment').props.value, '333,34');
    owner.selectMode('Manual'); assert.equal(owner.input('installment').props.value, '350,25');
    owner.change('installment', '').selectMode('Automático').change('price', '900').selectMode('Manual');
    assert.equal(owner.input('installment').props.value, '');
    assert.equal(owner.preview().installment, null);
  });
  await test('existing custom, null and zero amounts open unchanged in manual mode', () => {
    for (const [amount, display] of [[39999, '399,99'], [null, ''], [0, '0,00']]) {
      const owner = mount(product({ installment: amount }));
      assert.equal(owner.mode('Manual').props['aria-pressed'], true);
      assert.equal(owner.input('installment').props.value, display);
      owner.change('price', '1.200,00').change('months', '4');
      assert.equal(owner.input('installment').props.value, display);
      owner.selectMode('Automático'); assert.equal(owner.input('installment').props.value, '300,00');
      owner.selectMode('Manual'); assert.equal(owner.input('installment').props.value, display);
    }
  });
  await test('automatic saving recalculates current form values and ignores a stale installment field', async () => {
    const owner = mount().change('price', '900').change('months', '3');
    await owner.submit(formValues());
    assert.equal(mutations.length, 1); assert.equal(saved, 1); assert.equal(closed, 1);
    const [store, operation, { p_products: [payload] }] = mutations[0];
    assert.equal(store, STORE); assert.equal(operation, 'save_product_versions');
    assert.deepEqual([payload.price, payload.months, payload.installment, payload.cost], [100000, 3, 33334, 60000]);
    assert.equal(Object.hasOwn(payload, 'stock'), false);
    await owner.submit(formValues({ price: '', installment: '999,00' }));
    assert.equal(mutations[0][2].p_products[0].price, null);
    assert.equal(mutations[0][2].p_products[0].installment, null, 'a blank cash price does not fabricate a financed price');
  });
  await test('manual saving honors its value while invalid automatic plans never reach the mutation', async () => {
    const manual = mount(product());
    await manual.submit(formValues({ installment: '350,25' }));
    assert.equal(mutations[0][2].p_products[0].installment, 35025);
    const automatic = mount().change('price', '1.000,00').change('months', '3');
    for (const count of ['', '0', '49', '1.5', '1e1']) {
      await automatic.submit(formValues({ months: count }));
      assert.equal(mutations.length, 0, 'invalid count ' + JSON.stringify(count)); assert.equal(saved, 0); assert.equal(closed, 0);
    }
    await automatic.submit(formValues({ price: '0,02', months: '3' }));
    assert.equal(mutations.length, 0, 'cannot fabricate zero-cent installments');
  });
  await test('the fee and payer update automatic installments and preserve private preview data', () => {
    const owner = mount().change('price', '1.000,00').change('months', '3').change('card_fee_rate', '5');
    assert.equal(owner.input('card_fee_payer').props.value, 'customer');
    assert.equal(owner.input('installment').props.value, '350,88');
    assert.equal(owner.preview().installment, 35088);
    assert.deepEqual(owner.estimate(), ['R$52,64', 'R$1.000,00']);
    owner.input('card_fee_rate').props.onBlur(); owner.render();
    assert.equal(owner.input('card_fee_rate').props.value, '5,00');
    assert.equal(owner.input('installment').props.value, '350,88');
    owner.change('card_fee_payer', 'store');
    assert.equal(owner.input('installment').props.value, '333,34');
    assert.equal(owner.preview().installment, 33334);
    assert.deepEqual(owner.estimate(), ['R$50,01', 'R$950,01']);
    owner.change('card_fee_payer', 'customer').change('card_fee_rate', '10');
    assert.equal(owner.input('installment').props.value, '370,38');
    const previewGroup = nodes(owner.tree, node => node.type === inert.get('ProductCardPreview'))[0].props.group;
    for (const row of previewGroup.variants) {
      for (const key of ['cost', 'stock', 'store_id', 'card_fee_bps', 'card_fee_payer', 'installment_mode']) assert.equal(Object.hasOwn(row, key), false);
    }
  });
  await test('manual values and empty drafts survive fee, payer, price and count changes', () => {
    const owner = mount().change('price', '1.000,00').change('months', '3').change('card_fee_rate', '5').selectMode('Manual');
    assert.equal(owner.input('installment').props.value, '350,88', 'first manual draft starts with the fee-adjusted amount');
    owner.change('installment', '400,25').change('card_fee_rate', '7,50').change('card_fee_payer', 'store').change('price', '1.200,00').change('months', '4');
    assert.equal(owner.input('installment').props.value, '400,25');
    assert.equal(owner.preview().installment, 40025);
    assert.deepEqual(owner.estimate(), ['R$120,08', 'R$1.480,92'], 'manual estimates use the custom total without rewriting its amount');
    owner.selectMode('Automático'); assert.equal(owner.input('installment').props.value, '300,00');
    owner.change('card_fee_payer', 'customer').selectMode('Manual');
    assert.equal(owner.input('installment').props.value, '400,25');
    owner.change('installment', '').selectMode('Automático').change('card_fee_rate', '4,25').change('card_fee_payer', 'store').selectMode('Manual');
    assert.equal(owner.input('installment').props.value, ''); assert.equal(owner.preview().installment, null);
  });
  await test('reopening persisted calculation preferences restores automatic mode, fee and preview', () => {
    const owner = mount(product({ installment: 35088, card_fee_bps: 500, card_fee_payer: 'customer', installment_mode: 'automatic' }));
    assert.equal(owner.mode('Automático').props['aria-pressed'], true);
    assert.equal(owner.input('card_fee_rate').props.value, '5,00');
    assert.equal(owner.input('card_fee_payer').props.value, 'customer');
    assert.equal(owner.input('installment').props.readOnly, true);
    assert.equal(owner.input('installment').props.value, '350,88'); assert.equal(owner.preview().installment, 35088);
    owner.change('price', '1.200,00');
    assert.equal(owner.input('installment').props.value, '421,06');
    owner.selectMode('Manual');
    assert.equal(owner.input('installment').props.value, '421,06', 'first manual edit of a reopened automatic product starts from the current calculation');
    owner.change('price', '1.500,00');
    assert.equal(owner.input('installment').props.value, '421,06', 'the newly initialized manual draft stays fixed');
    const legacy = mount(product());
    assert.equal(legacy.mode('Manual').props['aria-pressed'], true);
    assert.equal(legacy.input('card_fee_rate').props.value, '0,00');
    assert.equal(legacy.input('card_fee_payer').props.value, 'store');
    assert.equal(legacy.input('installment').props.value, '399,99');
  });
  await test('saving uses the latest fee and payer and persists all preferences with exact centavos', async () => {
    const owner = mount().change('price', '900').change('months', '3').change('card_fee_rate', '2');
    await owner.submit(formValues({ card_fee_rate: '5,00', card_fee_payer: 'customer' }));
    assert.equal(mutations.length, 1); assert.equal(saved, 1); assert.equal(closed, 1);
    let payload = mutations[0][2].p_products[0];
    assert.deepEqual([payload.price, payload.months, payload.installment], [100000, 3, 35088]);
    assert.deepEqual([payload.card_fee_bps, payload.card_fee_payer, payload.installment_mode], [500, 'customer', 'automatic']);
    await owner.submit(formValues({ card_fee_rate: '5,00', card_fee_payer: 'store' }));
    payload = mutations[0][2].p_products[0];
    assert.deepEqual([payload.installment, payload.card_fee_bps, payload.card_fee_payer, payload.installment_mode], [33334, 500, 'store', 'automatic']);
    const manual = mount(product());
    await manual.submit(formValues({ card_fee_rate: '5,00', card_fee_payer: 'customer', installment: '400,25' }));
    payload = mutations[0][2].p_products[0];
    assert.deepEqual([payload.installment, payload.card_fee_bps, payload.card_fee_payer, payload.installment_mode], [40025, 500, 'customer', 'manual']);
    assert.equal(Object.hasOwn(payload, 'stock'), false);
  });
  await test('invalid rates never reach the save mutation in automatic or manual mode', async () => {
    for (const owner of [mount().change('price', '1.000,00').change('months', '3'), mount(product())]) {
      for (const rate of ['100', '100,00', '-5', '1.234', '5,000', '1e1', '%', 'R$ 5']) {
        owner.change('card_fee_rate', rate);
        assert.equal(owner.input('card_fee_rate').props['aria-invalid'], true, rate);
        await owner.submit(formValues({ card_fee_rate: rate, card_fee_payer: 'customer' }));
        assert.equal(mutations.length, 0, 'invalid rate ' + JSON.stringify(rate)); assert.equal(saved, 0); assert.equal(closed, 0);
      }
      await owner.submit(formValues({ card_fee_rate: '5', card_fee_payer: 'other-store' }));
      assert.equal(mutations.length, 0, 'unrecognized payer is never persisted');
    }
  });
  await test('the new editor requires a photo and accepts the real local upload flow before saving', async () => {
    const owner=mount().change('name','iPhone 13').change('price','1.000,00');
    await owner.submit(owner.values(),false);
    assert.equal(mutations.length,0);assert.equal(saved,0);assert.equal(closed,0);
    assert.match(nodes(owner.tree,node=>node.props?.role==='alert')[0].props.children,/foto/);
    await owner.upload();await owner.submit(owner.values());
    assert.equal(mutations.length,1);assert.equal(mutations[0][1],'save_product_versions');
    assert.equal(mutations[0][2].p_products.length,1);
    assert.match(mutations[0][2].p_products[0].photos[0],/^https:\/\/storage\.example\.test\//);
    assert.equal(uploads.at(-1).options.upsert,false);
  });
  await test('128, 256 and 512 GB keep separate amounts, fees, battery and manual drafts in one atomic payload', async () => {
    const owner=mount().change('name','iPhone 13').change('category','Seminovo')
      .change('description','Aparelho revisado.\nAcompanha cabo e garantia.')
      .change('price','1.000,00').change('cost','400,00').change('months','3')
      .change('battery_health','89').change('card_fee_rate','5').selectMode('Manual').change('installment','400,25');
    const firstId=owner.preview().id;
    owner.toggle('256 GB');
    assert.equal(owner.input('price').props.value,'');assert.equal(owner.input('battery_health').props.value,'');
    assert.equal(owner.input('card_fee_rate').props.value,'0,00','unselected defaults never inherit edits from another capacity');
    owner.change('price','2.000,00').change('cost','900,00').change('months','4')
      .change('battery_health','91').change('card_fee_rate','3').change('card_fee_payer','store');
    const secondId=owner.preview().id;
    assert.equal(owner.input('installment').props.value,'500,00');
    owner.toggle('512 GB').change('price','3.000,00').change('cost','1.200,00').change('months','6')
      .change('battery_health','95').change('card_fee_rate','4,50');
    const thirdId=owner.preview().id;
    assert.equal(owner.input('installment').props.value,'523,57');
    owner.selectVersion('128 GB');
    assert.equal(owner.mode('Manual').props['aria-pressed'],true);
    assert.deepEqual(['price','cost','months','battery_health','card_fee_rate','installment'].map(name=>owner.input(name).props.value),['1.000,00','400,00','3','89','5','400,25']);
    owner.selectMode('Automático').selectVersion('256 GB').selectVersion('128 GB').selectMode('Manual');
    assert.equal(owner.input('installment').props.value,'400,25','custom draft survives a capacity switch while in automatic mode');
    owner.change('installment','').selectVersion('512 GB').selectVersion('128 GB');
    assert.equal(owner.input('installment').props.value,'','intentional manual consultation survives capacity switches');
    owner.change('installment','400,25').selectVersion('512 GB');
    assert.deepEqual(['price','cost','months','battery_health','card_fee_rate'].map(name=>owner.input(name).props.value),['3.000,00','1.200,00','6','95','4,50']);
    const previews=owner.previewGroup().variants;
    assert.equal(previews.length,3);
    for(const row of previews){assert.equal(row.description,'Aparelho revisado.\nAcompanha cabo e garantia.');for(const key of ['cost','stock','store_id','card_fee_bps','card_fee_payer','installment_mode'])assert.equal(Object.hasOwn(row,key),false);}
    await owner.submit(owner.values({price:'3.100,00',months:'5',card_fee_rate:'5,00',card_fee_payer:'customer'}));
    assert.equal(mutations.length,1);assert.equal(mutations[0][1],'save_product_versions');
    const payload=mutations[0][2].p_products;
    assert.deepEqual(payload.map(row=>row.id),[firstId,secondId,thirdId]);
    assert.deepEqual(payload.map(row=>[row.name,row.price,row.cost,row.installment,row.months,row.battery_health,row.card_fee_bps,row.card_fee_payer,row.installment_mode]),[
      ['iPhone 13 · 128 GB',100000,40000,40025,3,89,500,'customer','manual'],
      ['iPhone 13 · 256 GB',200000,90000,50000,4,91,300,'store','automatic'],
      ['iPhone 13 · 512 GB',310000,120000,65264,5,95,500,'customer','automatic'],
    ]);
    for(const row of payload){assert.equal(Object.hasOwn(row,'stock'),false);assert.equal(row.photos.length,1);assert.equal(row.description,previews[0].description);}
    await owner.submit(owner.values({price:'3.100,00',months:'5',card_fee_rate:'5,00',card_fee_payer:'customer'}));
    assert.deepEqual(mutations[0][2].p_products.map(row=>row.id),[firstId,secondId,thirdId],'retry uses stable IDs instead of duplicating capacities');
  });
  await test('existing siblings are optional and deselection never deletes or overwrites an omitted version',async()=>{
    const first=product(),second=product({id:'existing-256',name:'iPhone 13 · 256 GB',price:200000,stock:9,battery_health:96,description:'Descrição da versão de 256 GB',active:true});
    const catalog=[first,second],before=structuredClone(catalog),owner=mount(first,catalog);
    assert.equal(owner.capacity('128 GB').props['aria-pressed'],true);
    assert.equal(owner.capacity('256 GB').props['aria-pressed'],false);
    owner.change('description','Nova descrição das selecionadas').toggle('256 GB').change('price','2.100,00');
    owner.toggle('128 GB');
    assert.equal(owner.capacity('256 GB').props.disabled,true,'at least one version remains selected');
    assert.equal(owner.previewGroup().variants.find(row=>row.id===first.id).description,first.description,'unselected public sibling retains its saved description');
    assert.equal(owner.preview().description,'Nova descrição das selecionadas');
    await owner.submit(owner.values());
    assert.equal(mutations.length,1);assert.equal(mutations[0][1],'save_product_versions');
    assert.deepEqual(mutations[0][2].p_products.map(row=>row.id),[second.id]);
    assert.equal(mutations[0][2].p_products[0].price,210000);
    assert.deepEqual(catalog,before,'source catalog and its stock remain untouched');
    owner.toggle('128 GB').selectVersion('128 GB');
    assert.equal(owner.input('price').props.value,'1.000,00');assert.equal(owner.input('battery_health').props.value,'89');
  });
  await test('invalid hidden capacity data blocks the entire save and focuses that capacity without a partial mutation',async()=>{
    const owner=mount(product()).toggle('256 GB').change('price','2.000,00').change('battery_health','101').selectVersion('128 GB');
    await owner.submit(owner.values());
    assert.equal(mutations.length,0);assert.equal(saved,0);assert.equal(closed,0);
    assert.equal(owner.tab('256 GB').props['aria-selected'],true);
    assert.match(nodes(owner.tree,node=>node.props?.role==='alert')[0].props.children,/256 GB.*bateria/);
    owner.change('battery_health','94');await owner.submit(owner.values());
    assert.equal(mutations.length,1);assert.equal(mutations[0][2].p_products.length,2);
  });
  await test('compact and spaced capacity aliases reuse the same existing option and stable ID',async()=>{
    const first=product(),second=product({id:'existing-compact-256',name:'iPhone 13 · 256GB',price:200000});
    const owner=mount(first,[first,second]);
    assert.equal(nodes(owner.tree,node=>node.props?.['aria-label']==='Selecionar 256 GB').length,1);
    owner.custom('256GB');assert.equal(owner.preview().id,second.id);
    owner.custom('0256 gb');assert.equal(owner.preview().id,second.id);
    assert.equal(nodes(owner.tree,node=>node.props?.role==='tab').length,2);
    await owner.submit(owner.values());
    assert.equal(mutations[0][2].p_products.length,2);
    assert.equal(mutations[0][2].p_products.find(row=>row.id===second.id).name,'iPhone 13 · 256 GB');
  });
  await test('changing category preserves consultation values and deliberate drafts instead of resetting them',()=>{
    const owner=mount().change('name','Modelo para consulta').change('cost','200,00').change('months','6')
      .change('card_fee_rate','7,50').change('card_fee_payer','store').selectMode('Manual').change('installment','');
    owner.input('active').props.onChange({target:{checked:true}});owner.render();
    const id=owner.preview().id;
    owner.change('category','Apple Watch');
    assert.equal(owner.preview().id,id);assert.ok(owner.tab('128 GB'));
    assert.equal(owner.input('price').props.value,'');assert.equal(owner.input('cost').props.value,'200,00');
    assert.equal(owner.input('months').props.value,'6');assert.equal(owner.input('card_fee_rate').props.value,'7,50');
    assert.equal(owner.input('card_fee_payer').props.value,'store');assert.equal(owner.input('installment').props.value,'');
    assert.equal(owner.mode('Manual').props['aria-pressed'],true);assert.equal(owner.input('active').props.checked,true);
    assert.ok(owner.capacity('40 mm GPS'));assert.match(nodes(owner.tree,node=>node.props?.className==='product-version-notice')[0].props.children,/mantidos/);
    owner.change('category','Seminovo');
    assert.equal(owner.preview().id,id);assert.equal(owner.input('cost').props.value,'200,00');
    assert.equal(owner.input('installment').props.value,'');assert.ok(owner.capacity('256 GB'));
    const pristine=mount().change('category','Apple Watch');
    assert.equal(pristine.tab('40 mm GPS').props['aria-selected'],true,'a pristine registration starts with the appropriate watch size');
    pristine.change('category','Lacrado');assert.equal(pristine.tab('128 GB').props['aria-selected'],true);
  });
} finally { globalThis.FormData = OriginalFormData; globalThis.Image = OriginalImage; }
console.log(`Catalog installment editor checks passed (${scenarios} scenarios; real transitions, preserved manual drafts, public preview and exact save payloads; no network).`);
