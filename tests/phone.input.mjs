import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';

const require = createRequire(import.meta.url), cache = new Map();
function load(filename) {
  if (cache.has(filename)) return cache.get(filename).exports;
  const module = { exports: {} }; cache.set(filename, module);
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const scopedRequire = name => name.startsWith('.') ? load(path.resolve(path.dirname(filename), name + '.ts')) : require(name);
  new Function('require', 'module', 'exports', code)(scopedRequire, module, module.exports);
  return module.exports;
}
const { formatContactPhone } = load(path.resolve('src/lib/br.ts'));
const { displayCustomerPhone, whatsappNumber, whatsappUrl } = load(path.resolve('src/features/admin/receipts/whatsapp.ts'));
const complete = [
  ['11987654321', '(11) 98765-4321', '5511987654321'],
  ['4734567890', '(47) 3456-7890', '554734567890'],
  ['+55 (11) 98765-4321', '(11) 98765-4321', '5511987654321'],
  ['554734567890', '(47) 3456-7890', '554734567890'],
  ['55987654321', '(55) 98765-4321', '5555987654321'],
];
for (const [input, masked, canonical] of complete) {
  assert.equal(formatContactPhone(input), masked);
  assert.equal(whatsappNumber(masked), canonical);
  assert.equal(displayCustomerPhone(canonical), masked);
  assert.equal(whatsappUrl(canonical), 'https://wa.me/' + canonical);
}
for (const [input, expected] of [['', ''], ['4', '(4'], ['47', '(47'], ['479', '(47) 9'], ['4798765', '(47) 9876-5'], ['47987654321', '(47) 98765-4321']]) assert.equal(formatContactPhone(input), expected);
for (const input of ['+1 202 555 0123', '119876543210', '11987654321 ramal 4', '+55', '+5547']) assert.equal(formatContactPhone(input), input, 'Never truncate or silently turn another number into a valid BR phone.');
for (const input of ['12345', '00987654321', '+1 202 555 0123', 'not a phone']) {
  assert.equal(whatsappNumber(input), null);
  assert.equal(displayCustomerPhone(input), input, 'Unrecognized saved text stays visible for correction.');
}
console.log('Customer phone checks passed: live DDD masks, fixed/mobile, country prefix, DDD55, safe legacy display and WhatsApp destination.');
