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
let active, mutations = [], saved = 0, closed = 0;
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
    if (name === '@/lib/supabase/browser') return { getSupabase() { throw new Error('No Supabase access is allowed.'); } };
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
function mount(current = null) {
  const owner = { cells: [], cursor: 0, tree: null };
  owner.render = () => {
    owner.cursor = 0; active = owner;
    owner.tree = ProductEditor({ product: current, catalog: current ? [current] : [], onClose() { closed++; }, async onSaved() { saved++; } });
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
  owner.preview = () => nodes(owner.tree, node => node.type === inert.get('ProductCardPreview'))[0].props.group.variants.find(row => row.id === nodes(owner.tree, node => node.type === inert.get('ProductCardPreview'))[0].props.productId);
  owner.submit = async values => {
    mutations = []; saved = 0; closed = 0;
    const form = nodes(owner.tree, node => node.type === 'form')[0];
    await form.props.onSubmit({ preventDefault() {}, currentTarget: values });
    owner.render();
  };
  return owner.render();
}
const formValues = overrides => ({ name: 'iPhone 13 · 128 GB', category: 'Seminovo', description: 'Teste de cálculo', battery_health: '89', price: '1.000,00', cost: '600,00', installment: '999,00', months: '3', warranty: '3 meses de garantia', active: 'on', ...overrides });
const OriginalFormData = globalThis.FormData;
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
    for (const key of ['cost', 'stock', 'store_id']) assert.equal(Object.hasOwn(owner.preview(), key), false);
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
    const [store, operation, { p_product: payload }] = mutations[0];
    assert.equal(store, STORE); assert.equal(operation, 'save_product');
    assert.deepEqual([payload.price, payload.months, payload.installment, payload.cost], [100000, 3, 33334, 60000]);
    assert.equal(Object.hasOwn(payload, 'stock'), false);
    await owner.submit(formValues({ price: '', installment: '999,00' }));
    assert.equal(mutations[0][2].p_product.price, null);
    assert.equal(mutations[0][2].p_product.installment, null, 'a blank cash price does not fabricate a financed price');
  });
  await test('manual saving honors its value while invalid automatic plans never reach the mutation', async () => {
    const manual = mount(product());
    await manual.submit(formValues({ installment: '350,25' }));
    assert.equal(mutations[0][2].p_product.installment, 35025);
    const automatic = mount().change('price', '1.000,00').change('months', '3');
    for (const count of ['', '0', '49', '1.5', '1e1']) {
      await automatic.submit(formValues({ months: count }));
      assert.equal(mutations.length, 0, 'invalid count ' + JSON.stringify(count)); assert.equal(saved, 0); assert.equal(closed, 0);
    }
    await automatic.submit(formValues({ price: '0,02', months: '3' }));
    assert.equal(mutations.length, 0, 'cannot fabricate zero-cent installments');
  });
} finally { globalThis.FormData = OriginalFormData; }
console.log(`Catalog installment editor checks passed (${scenarios} scenarios; real transitions, preserved manual drafts, public preview and exact save payloads; no network).`);
