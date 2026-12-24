import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import React from 'react';
import ts from 'typescript';

// Exercise the real editor submit handlers. Only React effects, UI shells and
// external mutations are inert; money parsing and preview data are production code.
const require = createRequire(import.meta.url), cache = new Map();
const STORE = '00000000-0000-4000-8000-000000000001';
let calls = [], saved = 0, closed = 0;
const hooks = { ...React,
  useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
  useRef: initial => ({ current: initial }), useEffect() {},
};
const inertComponents = new Map();
for (const name of ['AdminSelect', 'AdminMoneyInput', 'AdminDrawerHeader', 'AdminImageUpload', 'AdminIcon', 'AdminDialog', 'ProductCardPreview', 'StockHistory']) inertComponents.set(name, function InertComponent() { return null; });

function load(filename) {
  if (cache.has(filename)) return cache.get(filename).exports;
  if (filename.endsWith('.json')) return JSON.parse(fs.readFileSync(filename, 'utf8'));
  const module = { exports: {} }; cache.set(filename, module);
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { fileName: filename, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const scopedRequire = name => {
    if (name === 'react') return hooks;
    if (name.endsWith('.css')) return {};
    if (name === '@/components/store/StoreProvider') return { useStore: () => ({ id: STORE }) };
    if (name === '@/lib/supabase/browser') return { getSupabase: () => { throw new Error('No Supabase access is allowed in this test.'); } };
    if (name === './service') return { mutate: async (...args) => { calls.push(structuredClone(args)); } };
    if (name.startsWith('./') && inertComponents.has(name.slice(2))) return inertComponents.get(name.slice(2));
    if (!name.startsWith('@/') && !name.startsWith('.')) return require(name);
    const base = name.startsWith('@/') ? path.resolve('src', name.slice(2)) : path.resolve(path.dirname(filename), name);
    const resolved = [base, base + '.tsx', base + '.ts', base + '.json'].find(file => fs.existsSync(file) && fs.statSync(file).isFile());
    assert.ok(resolved, 'Cannot resolve ' + name);
    return load(resolved);
  };
  // The internal quick editor gets a test-only export in memory, never in source.
  const exposeQuick = filename.endsWith('ProductsPanel.tsx') ? '\nmodule.exports.quickForTest = QuickEdit;' : '';
  new Function('require', 'module', 'exports', code + exposeQuick)(scopedRequire, module, module.exports);
  return module.exports;
}
const ProductEditor = load(path.resolve('src/features/admin/ProductEditor.tsx')).default;
const QuickEdit = load(path.resolve('src/features/admin/ProductsPanel.tsx')).quickForTest;
const product = { store_id: STORE, id: 'money-test-phone', name: 'iPhone 13 · 128 GB', category: 'Seminovo', photos: ['/test-device.webp'], colors: ['Azul'], color_photos: { Azul: '/test-blue.webp' }, description: 'Aparelho revisado', battery_health: 89, price: 249929, cost: 125005, installment: 20833, months: 12, warranty: '3 meses de garantia', stock: 6, active: true };
const fields = overrides => ({ name: product.name, category: product.category, description: product.description, battery_health: '89', price: '2.499,29', cost: '1.250,05', installment: '208,33', months: '12', warranty: product.warranty, active: 'on', ...overrides });
function nodes(root, predicate) {
  if (!root || typeof root !== 'object') return [];
  return [...(predicate(root) ? [root] : []), ...React.Children.toArray(root.props?.children).flatMap(child => nodes(child, predicate))];
}
function editor(quick = false, currentProduct = product) {
  return (quick ? QuickEdit : ProductEditor)({ product:currentProduct, catalog: [currentProduct], onClose() { closed++; }, async onSaved() { saved++; }, onFull() {} });
}
const originalFormData = globalThis.FormData;
globalThis.FormData = class {
  constructor(values) { this.values = values; }
  get(name) { return this.values[name] ?? null; }
};
async function submit(values, quick = false, currentProduct = product) {
  calls = []; saved = 0; closed = 0;
  const form = nodes(editor(quick,currentProduct), node => node.type === 'form')[0]; assert.ok(form);
  await form.props.onSubmit({ preventDefault() {}, currentTarget: values });
}
let scenarios = 0;
async function test(name, run) { try { await run(); scenarios++; } catch (error) { error.message = name + ': ' + error.message; throw error; } }
try {
  await test('all three product money fields open with localized existing amounts', () => {
    const tree = editor();
    const inputs = nodes(tree, node => node.type === inertComponents.get('AdminMoneyInput'));
    assert.deepEqual(inputs.map(input => [input.props.name, input.props.value]), [['price', '2.499,29'], ['cost', '1.250,05'], ['installment', '208,33']]);
    const preview = nodes(tree, node => node.type === inertComponents.get('ProductCardPreview'))[0];
    assert.ok(preview);
    for (const variant of preview.props.group.variants) {
      for (const field of ['cost', 'stock', 'store_id']) assert.equal(Object.hasOwn(variant, field), false, 'Private management data must not enter the public preview.');
    }
  });

  await test('the actual full editor sends exact integer cents for localized price, cost and installment', async () => {
    await submit(fields());
    assert.equal(calls.length, 1); assert.equal(saved, 1); assert.equal(closed, 1);
    const [store, operation, { p_products: [payload] }] = calls[0];
    assert.equal(store, STORE); assert.equal(operation, 'save_product_versions');
    assert.equal(calls[0][2].p_products.length, 1, 'full registration uses an atomic batch even for one capacity');
    assert.deepEqual([payload.price, payload.cost, payload.installment], [249929, 125005, 20833]);
    assert.equal(payload.id, product.id); assert.equal(payload.name, product.name); assert.equal(payload.battery_health, 89);
    assert.deepEqual(payload.photos, product.photos); assert.deepEqual(payload.colors, product.colors); assert.deepEqual(payload.color_photos, product.color_photos);
    assert.equal(Object.hasOwn(payload, 'stock'), false, 'Saving prices must not overwrite inventory.');
  });

  await test('optional empty prices remain consultation and zero cost remains zero', async () => {
    await submit(fields({ price: '', installment: ' ', cost: '0,00' }));
    assert.equal(calls.length, 1);
    assert.deepEqual([calls[0][2].p_products[0].price, calls[0][2].p_products[0].cost, calls[0][2].p_products[0].installment], [null, 0, null]);
    await submit(fields({ price: '0,29', installment: '0.01', cost: 'R$ 1.250,05' }));
    assert.deepEqual([calls[0][2].p_products[0].price, calls[0][2].p_products[0].cost, calls[0][2].p_products[0].installment], [29, 125005, 1]);
  });

  await test('malformed, negative and forbidden zero amounts never reach the save mutation', async () => {
    for (const field of ['price', 'cost', 'installment']) {
      const invalid = ['-500', '1.234', '1,234', '1e3', '0,001', 'NaN', '90.000.000.000,01', ...(field === 'cost' ? ['', ' '] : ['0,00'])];
      for (const value of invalid) {
        await submit(fields({ [field]: value }));
        assert.equal(calls.length, 0, `${field}=${JSON.stringify(value)}`); assert.equal(saved, 0); assert.equal(closed, 0);
      }
    }
  });

  await test('quick price editing uses the same format and exact cents while preserving other amounts', async () => {
    const input = nodes(editor(true), node => node.type === inertComponents.get('AdminMoneyInput'))[0];
    assert.equal(input.props.value, '2.499,29');
    await submit(fields({ price: '3.499,95' }), true);
    assert.equal(calls.length, 1); assert.equal(calls[0][0], STORE); assert.equal(calls[0][1], 'save_product');
    const payload = calls[0][2].p_product;
    assert.equal(payload.price, 349995); assert.equal(payload.cost, product.cost); assert.equal(payload.installment, product.installment);
    await submit(fields({ price: '' }), true); assert.equal(calls[0][2].p_product.price, null);
    for (const price of ['0,00', '-1', '1.234', '1e3']) {
      await submit(fields({ price }), true); assert.equal(calls.length, 0); assert.equal(saved, 0); assert.equal(closed, 0);
    }
  });
  await test('quick price editing honors saved automatic fees while manual conditions remain untouched',async()=>{
    const automatic={...product,price:100000,months:3,installment_mode:'automatic',card_fee_bps:500,card_fee_payer:'customer'};
    await submit(fields({price:'1.000,00'}),true,automatic);
    assert.equal(calls.length,1);
    assert.equal(calls[0][2].p_product.installment,35088);
    assert.equal(calls[0][2].p_product.card_fee_bps,500);
    assert.equal(calls[0][2].p_product.card_fee_payer,'customer');
    assert.equal(calls[0][2].p_product.installment_mode,'automatic');
    assert.equal(calls[0][2].p_product.cost,product.cost);
    await submit(fields({price:'1.000,00'}),true,{...automatic,card_fee_payer:'store'});
    assert.equal(calls[0][2].p_product.installment,33334);
    await submit(fields({price:'1.000,00'}),true,{...automatic,installment_mode:'manual'});
    assert.equal(calls[0][2].p_product.installment,product.installment);
    await submit(fields({price:''}),true,automatic);
    assert.equal(calls[0][2].p_product.price,null);assert.equal(calls[0][2].p_product.installment,null);
    await submit(fields({price:'90.000.000.000,00'}),true,automatic);
    assert.equal(calls.length,0,'An overflowing fee repasse must not reach the RPC.');
  });
} finally { globalThis.FormData = originalFormData; }
console.log(`Product money checks passed (${scenarios} scenarios; real full/quick editor submissions, exact localized centavos, consultation and private preview data; no network).`);
