import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

const moduleUrl = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const compile = source => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const moneyUrl = moduleUrl(compile(fs.readFileSync('src/lib/money-input.ts', 'utf8')));
const helper = compile(fs.readFileSync('src/features/admin/catalog-installment.ts', 'utf8'))
  .replace(/from (["'])@\/lib\/money-input\1/, 'from ' + JSON.stringify(moneyUrl));
const { calculateCatalogInstallment: calculate } = await import(moduleUrl(helper));
let scenarios = 0;
function test(name, run) { try { run(); scenarios++; } catch (error) { error.message = name + ': ' + error.message; throw error; } }

test('localized prices and legacy decimal inputs produce exact uniform catalog amounts', () => {
  for (const [price, count, expected] of [
    ['3.000,00', '10', { amount: 30000, count: 10, total: 300000, rounding: 0 }],
    ['1.499,00', '12', { amount: 12492, count: 12, total: 149904, rounding: 4 }],
    ['R$ 1.000,00', '3', { amount: 33334, count: 3, total: 100002, rounding: 2 }],
    ['0,29', '2', { amount: 15, count: 2, total: 30, rounding: 1 }],
    ['0,01', '1', { amount: 1, count: 1, total: 1, rounding: 0 }],
    ['500.25', '4', { amount: 12507, count: 4, total: 50028, rounding: 3 }],
  ]) assert.deepEqual(calculate(price, count), expected);
  assert.deepEqual(calculate(' 3.000,00 ', ' 10 '), calculate('3.000,00', '10'));
});

test('rounding never discounts the cash price and is less than one cent per installment', () => {
  for (let count = 1; count <= 48; count++) {
    for (const price of [count, count + 1, 10001, 123456789, 9000000000000 - 48]) {
      const input = Math.floor(price / 100) + ',' + String(price % 100).padStart(2, '0');
      const result = calculate(input, String(count));
      assert.ok(Number.isSafeInteger(result.amount) && result.amount > 0);
      assert.ok(Number.isSafeInteger(result.total));
      assert.equal(result.total, result.amount * count);
      assert.ok(result.total >= price);
      assert.equal(result.rounding, result.total - price);
      assert.ok(result.rounding >= 0 && result.rounding < count);
      assert.ok(result.total - count < price, 'A smaller uniform amount would fall below the cash price.');
    }
  }
});

test('invalid prices and counts never silently become a payable plan', () => {
  for (const price of ['', ' ', '0', '0,00', '-1', '1.234', '1e3', 'NaN', 'Infinity', '90.000.000.000,01']) assert.throws(() => calculate(price, '12'), price);
  for (const count of ['', ' ', '0', '49', '-1', '1.5', '1,5', '1e1', '12foo', 'Infinity', 'NaN', '0x10', '+12']) assert.throws(() => calculate('3.000,00', count), count);
  assert.throws(() => calculate('0,01', '2'), 'Every installment must be at least one cent.');
  assert.throws(() => calculate('0,47', '48'), 'Tiny prices do not get multiplied into disproportionate catalog totals.');
});

test('the full rounded catalog total obeys the same monetary bound as payment plans', () => {
  assert.deepEqual(calculate('90.000.000.000,00', '48'), { amount: 187500000000, count: 48, total: 9000000000000, rounding: 0 });
  assert.throws(() => calculate('90.000.000.000,00', '47'), 'A valid cash price cannot round above the supported plan total.');
  assert.deepEqual(calculate('89.999.999.999,53', '47'), { amount: 191489361702, count: 47, total: 8999999999994, rounding: 41 });
});

console.log(`Catalog installment checks passed (${scenarios} scenarios; localized prices, exact centavos, positive installments and bounded rounding totals, no network).`);
