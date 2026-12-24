import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

const moduleUrl = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const compile = source => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const moneyUrl = moduleUrl(compile(fs.readFileSync('src/lib/money-input.ts', 'utf8')));
const helper = compile(fs.readFileSync('src/features/admin/catalog-installment.ts', 'utf8'))
  .replace(/from (["'])@\/lib\/money-input\1/, 'from ' + JSON.stringify(moneyUrl));
const { calculateCatalogInstallment: calculate, parseCardFeeInput, formatCardFeeBps, formatCardFeeInput, estimateCatalogFee } = await import(moduleUrl(helper));
const basePlan = ({amount,count,total,rounding}) => ({amount,count,total,rounding});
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
  ]) {
    const result=calculate(price,count);
    assert.deepEqual(basePlan(result),expected);
    assert.equal(result.feeBps,0);assert.equal(result.fee,0);assert.equal(result.net,expected.total);assert.equal(result.target,result.price);
  }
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
  assert.deepEqual(basePlan(calculate('90.000.000.000,00', '48')), { amount: 187500000000, count: 48, total: 9000000000000, rounding: 0 });
  assert.throws(() => calculate('90.000.000.000,00', '47'), 'A valid cash price cannot round above the supported plan total.');
  assert.deepEqual(basePlan(calculate('89.999.999.999,53', '47')), { amount: 191489361702, count: 47, total: 8999999999994, rounding: 41 });
});

test('percentage entry uses exact basis points and rejects invalid or ambiguous fees',()=>{
  for(const [input,bps,display] of [['',0,''],['  ',0,''],['0',0,'0,00'],['5',500,'5,00'],['5.25',525,'5,25'],[' 5,25 % ',525,'5,25'],['0,01%',1,'0,01'],['99,99',9999,'99,99'],['005',500,'5,00']]){
    assert.equal(parseCardFeeInput(input),bps);assert.equal(formatCardFeeInput(input),display);assert.equal(parseCardFeeInput(formatCardFeeBps(bps)),bps);
  }
  for(const invalid of ['%','5%%','-5','+5','1e1','0x10','5,001','1.000','1,000','100','100,00','500','1,5.2','NaN','Infinity',',5','5,'])assert.throws(()=>parseCardFeeInput(invalid),invalid);
  for(const invalid of [-1,0.5,10000,NaN,Infinity])assert.throws(()=>formatCardFeeBps(invalid));
});

test('passing the fee recovers the cash price rather than merely adding its percentage',()=>{
  const result=calculate('1.000,00','3','5,00','customer');
  assert.deepEqual(result,{price:100000,target:105264,feeBps:500,feePayer:'customer',amount:35088,count:3,total:105264,rounding:0,fee:5264,net:100000});
  assert.deepEqual(estimateCatalogFee(105000,500),{fee:5250,net:99750},'Adding5% does not recover the original R$1,000.');
  assert.deepEqual(estimateCatalogFee(result.total,result.feeBps),{fee:result.fee,net:result.net});
});

test('the store option absorbs the fee without adding it to the installment base',()=>{
  const result=calculate('1.000,00','3','5,00','store');
  assert.deepEqual(result,{price:100000,target:100000,feeBps:500,feePayer:'store',amount:33334,count:3,total:100002,rounding:2,fee:5001,net:95001});
  assert.deepEqual(estimateCatalogFee(120000,500),{fee:6000,net:114000},'Manual totals estimate fee/net without changing the chosen amount.');
  assert.deepEqual(estimateCatalogFee(0,0),{fee:0,net:0});
});

test('exact integer gross-up covers the target for every count and no smaller uniform amount would',()=>{
  const ceil=(value,divisor)=>(value+divisor-1n)/divisor;
  for(let count=1;count<=48;count++)for(const price of [10000,10001,123456789])for(const rate of [0,1,500,1525,9999]){
    const input=Math.floor(price/100)+','+String(price%100).padStart(2,'0');
    const rateInput=formatCardFeeBps(rate), customer=calculate(input,String(count),rateInput,'customer'), store=calculate(input,String(count),rateInput,'store');
    const target=Number(ceil(BigInt(price)*10000n,10000n-BigInt(rate)));
    assert.equal(customer.target,target);assert.equal(customer.total,customer.amount*count);assert.ok(customer.net>=price);
    assert.ok(customer.rounding>=0&&customer.rounding<count);assert.equal(customer.rounding,customer.total-target);
    assert.equal(customer.fee,Number(ceil(BigInt(customer.total)*BigInt(rate),10000n)));
    const smaller=(customer.amount-1)*count;
    assert.ok(estimateCatalogFee(smaller,rate).net<price);
    assert.equal(store.target,price);assert.equal(store.total,calculate(input,String(count)).total);assert.ok(store.net<=store.total);
  }
});

test('invalid fees, payer choices and overflowing repasses never produce payable values',()=>{
  assert.throws(()=>calculate('1.000,00','3','100','customer'));
  assert.throws(()=>calculate('1.000,00','3','5','unknown'));
  assert.throws(()=>calculate('90.000.000.000,00','1','0,01','customer'));
  assert.throws(()=>calculate('1.000,00','3','-5','store'));
  for(const total of [-1,0.5,NaN,Infinity,9000000000001])assert.throws(()=>estimateCatalogFee(total,500));
  for(const rate of [-1,0.5,10000,NaN])assert.throws(()=>estimateCatalogFee(100000,rate));
  const high=calculate('90.000.000.000,00','48','99,99','store');assert.ok(Number.isSafeInteger(high.net)&&Number.isSafeInteger(high.fee));
});

console.log(`Catalog installment checks passed (${scenarios} scenarios; exact basis points, gross-up/absorption, manual fee estimates, centavo bounds and uniform rounding invariants, no network).`);
