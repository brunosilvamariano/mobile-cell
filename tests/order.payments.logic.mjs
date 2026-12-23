import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

// The same frontend helpers used by OrderEditor/OrderDetails. Monetary and
// calendar vectors below match tests/order.payments.database.mjs (real SQL).
const source = fs.readFileSync("src/features/admin/order-payments.ts", "utf8");
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { todayLocal, dateWithOffset, monthlyDueDate, shortDate, moneyInputCents, calculateOrderTotals, buildInstallmentSchedule, installmentLabel, activePayment, receivedTotal } = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
let scenarios = 0;
function test(name, run) { try { run(); scenarios++; } catch (error) { error.message = name + ": " + error.message; throw error; } }
const today = todayLocal(), nextYear = Number(today.slice(0, 4)) + 1;
const first = `${nextYear}-01-31`;
const plan = overrides => ({ method: "store_credit", pricing: "cash", installment_count: 3, down_payment: 2001, first_due_date: first, ...overrides });
const product = (id, overrides = {}) => ({ id, store_id: "store-a", name: "Modelo · 128 GB", category: "Seminovo", price: 10001, installment: 1001, months: 12, cost: 7777731, stock: 20, active: true, photos: [], description: "", warranty: null, ...overrides });

test("calendar preserves the original anchor rather than drifting after February", () => {
  assert.deepEqual([0, 1, 2, 3, 12].map(offset => monthlyDueDate("2028-01-31", offset)), ["2028-01-31", "2028-02-29", "2028-03-31", "2028-04-30", "2029-01-31"]);
  assert.deepEqual([0, 1, 2].map(offset => monthlyDueDate("2027-01-30", offset)), ["2027-01-30", "2027-02-28", "2027-03-30"]);
  assert.equal(monthlyDueDate("2100-01-31", 1), "2100-02-28", "century years follow the real Gregorian leap-year rule");
  assert.equal(monthlyDueDate("2028-02-29", 12), "2029-02-28");
  assert.equal(monthlyDueDate("2028-02-29", 13), "2029-03-29");
});

test("local dates and offsets cross month/year boundaries without timezone conversion", () => {
  assert.equal(todayLocal(new Date(2026, 0, 2, 23, 59)), "2026-01-02");
  assert.equal(dateWithOffset("2028-02-28", 1), "2028-02-29");
  assert.equal(dateWithOffset("2027-12-31", 1), "2028-01-01");
  assert.equal(dateWithOffset("2028-01-01", -1), "2027-12-31");
  assert.equal(shortDate("2028-02-29"), "29/02/2028");
  for (const date of ["2027-02-29", "2028-02-30", "2028-13-01", "2028-2-01", "not-a-date"]) assert.throws(() => monthlyDueDate(date, 1));
});

test("money input parses centavos explicitly and rejects ambiguous or malformed input", () => {
  for (const [input, cents] of [["0", 0], ["0,01", 1], ["1.20", 120], ["12.3", 1230], [" 1999,90 ", 199990], ["001,20", 120]]) assert.equal(moneyInputCents(input), cents);
  for (const input of ["", " ", "-1", "1.234,56", "1,234.56", "1.234", "1e3", "0x10", "NaN", "Infinity", "99999999999999999999999999999"]) assert.throws(() => moneyInputCents(input));
});

test("catalog totals match the SQL cash and installment vectors without using unit cost", () => {
  const products = [product("a"), product("b", { price: 20000, installment: null })];
  assert.deepEqual(calculateOrderTotals(products, [{ product_id: "a", quantity: 1 }]), { cashTotal: 10001, installmentTotal: 12012 });
  assert.deepEqual(calculateOrderTotals(products, [{ product_id: "a", quantity: 2 }, { product_id: "b", quantity: 3 }, { product_id: "a", quantity: 1 }]), { cashTotal: 90003, installmentTotal: 96036 });
  assert.deepEqual(calculateOrderTotals([product("a", { cost: 1 })], [{ product_id: "a", quantity: 1 }]), { cashTotal: 10001, installmentTotal: 12012 });
  for (const lines of [[], [{ product_id: "missing", quantity: 1 }], [{ product_id: "a", quantity: 0 }], [{ product_id: "a", quantity: 100 }], [{ product_id: "a", quantity: 1.5 }]]) assert.throws(() => calculateOrderTotals(products, lines));
  assert.throws(() => calculateOrderTotals([product("a", { price: null })], [{ product_id: "a", quantity: 1 }]));
  assert.throws(() => calculateOrderTotals([product("a", { price: Number.MAX_SAFE_INTEGER })], [{ product_id: "a", quantity: 2 }]));
});

test("direct-store installments match the SQL entry and exact-cent distribution", () => {
  const selectedPlan = Object.freeze(plan({ down_payment_due_date: today }));
  const rows = buildInstallmentSchedule(10001, selectedPlan);
  assert.deepEqual(rows.map(row => row.number), [0, 1, 2, 3]);
  assert.deepEqual(rows.map(row => row.amount), [2001, 2667, 2667, 2666]);
  assert.deepEqual(rows.map(row => row.due_date), [today, first, `${nextYear}-02-${new Date(Date.UTC(nextYear, 2, 0)).getUTCDate()}`, `${nextYear}-03-31`]);
  assert.equal(rows.reduce((sum, row) => sum + row.amount, 0), 10001);
  assert.equal(selectedPlan.down_payment, 2001, "preview never rewrites the agreed plan");
});

test("all supported counts preserve positive integer centavos and the full balance", () => {
  for (let count = 1; count <= 48; count++) {
    for (const total of [count + 17, 10001, 99999, 123456789]) {
      const rows = buildInstallmentSchedule(total, plan({ installment_count: count, down_payment: 17 }));
      assert.equal(rows.length, count + 1);
      assert.equal(rows.reduce((sum, row) => sum + row.amount, 0), total);
      const installments = rows.slice(1).map(row => row.amount);
      assert.ok(installments.every(amount => Number.isSafeInteger(amount) && amount >= 1));
      assert.ok(Math.max(...installments) - Math.min(...installments) <= 1);
    }
  }
});

test("physical card installments are one store receipt, not monthly customer debt", () => {
  const rows = buildInstallmentSchedule(12012, plan({ method: "credit", pricing: "catalog_installment", installment_count: 12, down_payment: 2012 }));
  assert.deepEqual(rows.map(row => row.amount), [2012, 10000]);
  assert.deepEqual(rows.map(row => row.number), [0, 1]);
  assert.equal(buildInstallmentSchedule(12012, plan({ method: "credit", pricing: "catalog_installment", installment_count: 48, down_payment: 0 })).length, 1);
  assert.equal(installmentLabel({ payment_method: "credit", installment_count: 12 }, 1), "Cartão em 12×");
});

test("cash, Pix and debit have one full payment and no invented entry", () => {
  for (const method of ["cash", "pix", "debit"]) assert.deepEqual(buildInstallmentSchedule(10001, plan({ method, installment_count: 1, down_payment: 0 })), [{ number: 1, amount: 10001, due_date: first }]);
  assert.equal(installmentLabel({ payment_method: "pix", installment_count: 1 }, 1), "Pagamento à vista");
  assert.equal(installmentLabel({ payment_method: "store_credit", installment_count: 3 }, 0), "Entrada");
  assert.equal(installmentLabel({ payment_method: "store_credit", installment_count: 3 }, 2), "Parcela 2/3");
});

test("invalid financial plans are rejected just like the SQL API", () => {
  const invalid = [
    plan({ installment_count: 0 }), plan({ installment_count: 49 }), plan({ installment_count: 1.5 }), plan({ installment_count: "1.5" }),
    plan({ method: "pix", installment_count: 3 }), plan({ method: "cash", installment_count: 1, down_payment: 1 }),
    plan({ down_payment: 10001 }), plan({ down_payment: -1 }), plan({ down_payment: 1.5 }), plan({ down_payment: "1.5" }),
    plan({ pricing: "override" }), plan({ method: "fake", installment_count: 1, down_payment: 0 }),
    plan({ method: "pix", pricing: "catalog_installment", installment_count: 1, down_payment: 0 }),
    plan({ first_due_date: "2027-02-30" }), plan({ first_due_date: "1900-01-01" }),
    plan({ first_due_date: dateWithOffset(today, 3661) }), plan({ down_payment_due_date: "bad-date" }),
    plan({ down_payment_due_date: dateWithOffset(today, -367) }),
  ];
  for (const selectedPlan of invalid) assert.throws(() => buildInstallmentSchedule(10001, selectedPlan), JSON.stringify(selectedPlan));
  for (const total of [0, -1, NaN, Infinity, Number.MAX_SAFE_INTEGER, 9000000000001]) assert.throws(() => buildInstallmentSchedule(total, plan({ down_payment: 0 })));
  assert.throws(() => buildInstallmentSchedule(2, plan({ down_payment: 0, installment_count: 3 })), "a schedule cannot contain zero-cent installments");
});

test("plan date boundaries are explicit and inclusive", () => {
  for (const date of [dateWithOffset(today, -366), dateWithOffset(today, 3660)]) assert.equal(buildInstallmentSchedule(10001, plan({ first_due_date: date, down_payment_due_date: date }))[0].due_date, date);
  assert.throws(() => buildInstallmentSchedule(10001, plan({ first_due_date: dateWithOffset(today, -367) })));
});

test("voided receipts leave the active balance and another order stays separate", () => {
  const payments = [
    { id: "old", installment_id: "i1", order_id: "a", amount: 2001, voided_at: "2026-01-01T10:00:00Z" },
    { id: "replacement", installment_id: "i1", order_id: "a", amount: 2001, voided_at: null },
    { id: "second", installment_id: "i2", order_id: "a", amount: 2667, voided_at: null },
    { id: "foreign", installment_id: "other", order_id: "b", amount: 99999, voided_at: null },
  ];
  assert.equal(activePayment(payments, "i1").id, "replacement");
  assert.equal(activePayment(payments, "missing"), undefined);
  assert.equal(receivedTotal(payments, "a"), 4668);
  assert.equal(receivedTotal(payments, "b"), 99999);
  assert.equal(receivedTotal(payments, "unknown"), 0);
});

console.log(`Order payment logic checks passed (${scenarios} scenario groups; exact cents/calendar vectors match the SQL suite, no network).`);
