import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

async function load(source) {
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
}
const { cartKeys, persistStoreCart, readPrivacyChoice, readStoreCart, savePrivacyChoice } = await load(fs.readFileSync("src/components/cart/cart-storage.ts", "utf8"));
class MemoryStorage {
  values = new Map();
  reads = [];
  getItem(key) { this.reads.push(key); return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(key, value); }
  removeItem(key) { this.values.delete(key); }
}
const a = { id: "store-a", isLegacy: false }, b = { id: "store-b", isLegacy: false }, legacy = { id: "legacy-store", isLegacy: true };
const storage = new MemoryStorage();
storage.setItem("zenatocell-privacy-v1", JSON.stringify({ rememberCart: true }));
storage.setItem("zenatocell-cart", JSON.stringify({ "shared-product::Azul": 7 }));
assert.notEqual(cartKeys(a.id).cart, cartKeys(b.id).cart);
assert.notEqual(cartKeys(a.id).privacy, cartKeys(b.id).privacy);
assert.throws(() => cartKeys(""));
assert.deepEqual(readStoreCart(storage, a), { cart: {}, remember: false }, "a new store cannot inherit the legacy basket or consent");
assert.equal(readPrivacyChoice(storage, b), null);
assert.ok(!storage.reads.includes("zenatocell-cart") && !storage.reads.includes("zenatocell-privacy-v1"), "nonlegacy stores never read global legacy keys");
assert.deepEqual(readStoreCart(storage, legacy), { cart: { "shared-product::Azul": 7 }, remember: true }, "the legacy store can migrate its own consented basket");
assert.equal(storage.getItem("zenatocell-cart"), null, "the old basket is removed after migration");
assert.equal(JSON.parse(storage.getItem(cartKeys(legacy.id).privacy)).rememberCart, true);

savePrivacyChoice(storage, a, true);
savePrivacyChoice(storage, b, true);
storage.setItem(cartKeys(a.id).cart, JSON.stringify({ "shared-product::Azul": 1 }));
storage.setItem(cartKeys(b.id).cart, JSON.stringify({ "shared-product::Azul": 3 }));
assert.equal(readStoreCart(storage, a).cart["shared-product::Azul"], 1);
assert.equal(readStoreCart(storage, b).cart["shared-product::Azul"], 3, "the same SKU and color stay isolated between stores");
savePrivacyChoice(storage, a, false);
assert.deepEqual(readStoreCart(storage, a), { cart: {}, remember: false });
assert.equal(storage.getItem(cartKeys(a.id).cart), null);
assert.equal(persistStoreCart(storage, a, { "shared-product::Azul": 9 }), false, "a stale tab cannot persist the basket after consent is withdrawn");
assert.equal(storage.getItem(cartKeys(a.id).cart), null);
assert.equal(readStoreCart(storage, b).cart["shared-product::Azul"], 3, "rejecting optional storage in one store preserves another store's basket");
assert.equal(readStoreCart(storage, legacy).cart["shared-product::Azul"], 7);

storage.setItem(cartKeys(a.id).privacy, "not-json");
assert.equal(readPrivacyChoice(storage, a), null, "corrupt consent must ask again");
assert.deepEqual(readStoreCart(storage, a).cart, {});
storage.setItem(cartKeys(legacy.id).privacy, "not-json");
storage.setItem("zenatocell-privacy-v1", JSON.stringify({ rememberCart: true }));
assert.deepEqual(readStoreCart(storage, legacy), { cart: {}, remember: false }, "corrupt scoped consent cannot be replaced by old global consent");
savePrivacyChoice(storage, b, true);
storage.setItem(cartKeys(b.id).cart, JSON.stringify({ valid: 2, maximum: 99, zero: 0, negative: -1, overflow: 100, decimal: 1.5, text: "2", "": 1, ["x".repeat(240)]: 1 }));
assert.deepEqual(readStoreCart(storage, b).cart, { valid: 2, maximum: 99 }, "persisted basket values are validated before use");
for (const raw of ["null", "[]", "false", "broken-json"]) {
  storage.setItem(cartKeys(b.id).cart, raw);
  assert.deepEqual(readStoreCart(storage, b).cart, {});
}

const orderSource = fs.readFileSync("src/lib/order.ts", "utf8").replace('import { money } from "@/lib/format";', 'const money = value => "BRL " + value;');
const { orderMessage } = await load(orderSource);
const product = { id: "shared-product", name: "Modelo de teste", category: "Lacrado", price: 100 };
const message = orderMessage([product], { "shared-product": 2 }, 200, { label: "Entrega a combinar", price: 0, arranged: true }, null, "Loja B");
assert.match(message, /^Olá, Loja B!/);
assert.doesNotMatch(message, /Áuria|Zenato|Alameda|Joinville/);
assert.match(message, /Frete sob consulta/);
assert.match(message, /Total dos produtos: BRL 200/);
assert.doesNotMatch(message, /Entrega: retirada na loja/, "arranged delivery must not be represented as a pickup or a free shipping quote");
assert.match(orderMessage([], {}, 0, { label: "Retirar", price: 0 }, null, "Loja A"), /Entrega: retirada na loja/);
assert.match(orderMessage([], {}, 0, null, null), /^Olá!/);
console.log("Storefront basket, consent migration, cross-store isolation and WhatsApp identity checks passed.");
