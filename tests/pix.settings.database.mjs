import assert from "node:assert/strict";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";

// Real PostgreSQL/RLS in memory. Merchant keys and people below are test data;
// this test never connects to Supabase or changes the production configuration.
const db = new PGlite();
await db.exec(`create role anon; create role authenticated; create schema auth; create schema storage;
create table auth.users(id uuid primary key,email text);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key,bucket_id text,name text); alter table storage.objects enable row level security;`);
for (const file of ["001_admin.sql", "002_branding.sql", "003_product_validation.sql", "005_product_colors.sql", "006_product_color_photos.sql", "007_battery_health.sql", "008_individual_sellers.sql"]) await db.exec(fs.readFileSync("supabase/migrations/" + file, "utf8"));
await db.exec(fs.readFileSync("tests/fixtures/payment-multistore.sql", "utf8"));
const migrations = fs.readdirSync("supabase/migrations");
const paymentMigration = migrations.find(file => file.endsWith("_order_payment_plans.sql"));
const pixMigration = migrations.find(file => file.endsWith("_store_pix_settings.sql"));
assert.ok(paymentMigration && pixMigration, "reviewed payment/Pix migrations must exist");
await db.exec(fs.readFileSync("supabase/migrations/" + paymentMigration, "utf8"));

const A = "00000000-0000-4000-8000-000000000001", B = "00000000-0000-4000-8000-000000000002";
const owner = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", staff = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", foreign = "cccccccc-cccc-4ccc-8ccc-cccccccccccc", outsider = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
for (const [id, name, store, role] of [[owner, "Gestor A", A, "owner"], [staff, "Vendedor A", A, "staff"], [foreign, "Gestor B", B, "owner"], [outsider, "Sem acesso", null, null]]) {
  await db.query("insert into auth.users values($1,$2)", [id, id.slice(0, 4) + "@example.test"]);
  if (store) await db.query("insert into public.store_memberships(store_id,user_id,email,display_name,role,active) values($1,$2,$3,$4,$5,true)", [store, id, id.slice(0, 4) + "@example.test", name, role]);
}
await db.exec(`insert into public.tenant_products(store_id,id,name,category,photos,price,cost,installment,months,stock,active) values
('${A}','phone-a','Modelo A · 128 GB','Seminovo',array['/products/local-a.webp'],150000,90000,15000,12,10,true),
('${B}','phone-b','Modelo B · 256 GB','Lacrado',array['/products/local-b.webp'],200000,120000,null,12,10,true);`);
async function identity(id) { await db.exec("reset role"); await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id || ""]); await db.exec(id ? "set role authenticated" : "set role anon"); }
async function admin(sql, args = []) { await db.exec("reset role"); return db.query(sql, args); }
const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
let checks = 0;
function ok(condition, label) { assert.ok(condition, label); checks++; }
async function rejects(run, label) { await assert.rejects(run, undefined, label); checks++; }
const settings = overrides => ({ enabled: true, key_type: "phone", key: "+5547900000000", receiver_name: "Loja de Teste", receiver_city: "Cidade Local", ...overrides });
const save = (config, store = A) => db.query("select public.tenant_save_pix_settings($1,$2::jsonb)", [store, JSON.stringify(config)]);

// Populate an actual confirmed/paid sale before the migration so preservation
// checks exercise inventory, installment, receipt and financial records too.
await identity(owner);
const today = (await one("select current_date::text as value")).value;
const order = (await one("select public.tenant_create_order_v2($1,$2,$3,$4,$5::jsonb,$6::jsonb) as id", [A, "Cliente Local", "47900000000", "Somente teste em memória", JSON.stringify([{ product_id: "phone-a", quantity: 1 }]), JSON.stringify({ method: "pix", pricing: "cash", installment_count: 1, down_payment: 0, first_due_date: today, request_id: randomUUID() })])).id;
await db.query("select public.tenant_transition_order($1,$2,'confirmed')", [A, order]);
const installment = (await one("select id from public.tenant_order_installments where order_id=$1", [order])).id;
await db.query("select public.tenant_receive_installment($1,$2,$3::date,'pix',$4)", [A, installment, today, randomUUID()]);
const operationalTables = ["tenant_products", "tenant_orders", "tenant_order_items", "tenant_order_installments", "tenant_order_payments", "tenant_financial_entries", "tenant_stock_movements", "tenant_order_events", "tenant_store_branding", "store_memberships", "stores"];
async function operationalSnapshot() {
  const snapshot = {};
  for (const table of operationalTables) snapshot[table] = (await admin(`select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb) as rows from public.${table} t`)).rows[0].rows;
  return snapshot;
}
const before = await operationalSnapshot();
await db.exec(fs.readFileSync("supabase/migrations/" + pixMigration, "utf8"));
assert.deepEqual(await operationalSnapshot(), before, "additive Pix migration must preserve operational records"); checks++;

await identity(null);
await rejects(() => db.query("select * from public.tenant_pix_settings"), "anonymous cannot read merchant configuration");
await rejects(() => save(settings()), "anonymous cannot invoke merchant save RPC");
await rejects(() => db.query("select store_payments_private.save_pix_settings($1,$2::jsonb)", [A, JSON.stringify(settings())]), "anonymous cannot call the private implementation");
await identity(outsider);
ok((await db.query("select * from public.tenant_pix_settings")).rows.length === 0, "nonmember sees no merchant Pix settings");
await rejects(() => save(settings()), "nonmember cannot configure another merchant");

await identity(owner);
await save(settings({ receiver_name: "  Loja de Teste  ", receiver_city: " Cidade Local " }));
let row = await one("select * from public.tenant_pix_settings where store_id=$1", [A]);
ok(row.key === "+5547900000000" && row.receiver_name === "LOJA DE TESTE" && row.receiver_city === "CIDADE LOCAL" && row.enabled, "owner saves a normalized E.164/ASCII configuration");
ok(row.updated_by === owner, "database attributes configuration changes to the authenticated owner");
for (const statement of ["update public.tenant_pix_settings set enabled=false where store_id=$1", "delete from public.tenant_pix_settings where store_id=$1"]) await rejects(() => db.query(statement, [A]), "even an owner cannot bypass the validated save RPC");
await rejects(() => db.query("insert into public.tenant_pix_settings(store_id) values($1)", [B]), "direct inserts are not exposed");
await rejects(() => save(settings(), B), "owner cannot write another store by supplying its UUID");

await identity(staff);
ok((await one("select key from public.tenant_pix_settings where store_id=$1", [A])).key === "+5547900000000", "active seller can read their store's receiver for manual collection");
await rejects(() => save(settings({ key: "+5547900000001" })), "seller cannot change the merchant's payment destination");
await rejects(() => db.query("select store_payments_private.save_pix_settings($1,$2::jsonb)", [A, JSON.stringify(settings())]), "calling the private function does not bypass manager authorization");

await identity(foreign);
await save(settings({ key_type: "email", key: "LojaB@EXAMPLE.TEST", receiver_name: "Loja B", receiver_city: "Cidade B" }), B);
ok((await one("select key from public.tenant_pix_settings where store_id=$1", [B])).key === "lojab@example.test", "email keys are normalized to lower case");
ok((await db.query("select * from public.tenant_pix_settings where store_id=$1", [A])).rows.length === 0, "foreign-store manager cannot read the current merchant's key");
await rejects(() => save(settings(), A), "foreign-store manager cannot overwrite a receiver");
await identity(owner);
ok((await db.query("select * from public.tenant_pix_settings")).rows.length === 1, "unfiltered authenticated reads still return only authorized stores");
ok((await db.query("select * from public.tenant_pix_settings where store_id=$1", [B])).rows.length === 0, "explicit cross-store reads return no data");

const invalid = [
  null, [], {}, { enabled: "true" }, settings({ key_type: "bank-account" }), settings({ key: "47900000000" }), settings({ key: "+0123456789" }), settings({ key: "+1234567" }), settings({ key: "+1234567890123456" }),
  settings({ receiver_name: "N".repeat(26) }), settings({ receiver_city: "C".repeat(16) }), settings({ receiver_name: "Recebedor Á" }), settings({ receiver_city: "CIDADE\nLOCAL" }), settings({ receiver_name: " " }), settings({ receiver_city: " " }),
  settings({ key_type: "email", key: "no-at.example.test" }), settings({ key_type: "email", key: "a".repeat(65) + "@example.test" }), settings({ key_type: "cpf", key: "123.456.789-09" }), settings({ key_type: "cnpj", key: "1234567890123A" }), settings({ key_type: "random", key: "not-a-uuid" }),
];
for (const config of invalid) await rejects(() => save(config), "invalid keys, key types, wire names and flags are rejected before persistence");
await save(settings({ receiver_name: "N".repeat(25), receiver_city: "C".repeat(15), key_type: "email", key: "a".repeat(64) + "@example.test" }));
row = await one("select * from public.tenant_pix_settings where store_id=$1", [A]);
ok(row.key.length === 77 && row.receiver_name.length === 25 && row.receiver_city.length === 15, "exact BR Code key and receiver length limits are accepted");
for (const config of [settings({ key_type: "cpf", key: "12345678909" }), settings({ key_type: "cnpj", key: "ab123456789012" }), settings({ key_type: "random", key: "ABCDEFAB-1234-1234-ABCD-ABCDEF123456" })]) await save(config);
row = await one("select * from public.tenant_pix_settings where store_id=$1", [A]);
ok(row.key === "abcdefab-1234-1234-abcd-abcdef123456", "random Pix UUIDs are normalized without changing their value");
await save(settings({ enabled: false }));
row = await one("select * from public.tenant_pix_settings where store_id=$1", [A]);
ok(!row.enabled && row.key === "+5547900000000", "disabling a configured receiver retains its valid configuration for future use");
await save({ enabled: false, key_type: "phone", key: "" });
row = await one("select * from public.tenant_pix_settings where store_id=$1", [A]);
ok(!row.enabled && row.key === "" && row.receiver_name === "" && row.receiver_city === "", "clearing disabled settings cannot leave a stale recipient in the record");

// Privilege changes take effect for a live session without refreshing JWT data.
await save(settings());
await admin("update public.store_memberships set active=false where store_id=$1 and user_id=$2", [A, owner]);
await identity(owner);
await rejects(() => save(settings()), "a deactivated owner's existing session cannot update Pix settings");
ok((await db.query("select * from public.tenant_pix_settings")).rows.length === 0, "inactive membership also removes read access");
await admin("update public.store_memberships set active=true where store_id=$1 and user_id=$2", [A, owner]);
await admin("update public.stores set active=false where id=$1", [A]);
await identity(staff);
ok((await db.query("select * from public.tenant_pix_settings")).rows.length === 0, "suspending the store removes merchant settings from sellers too");
await identity(owner);
await rejects(() => save(settings()), "a suspended store cannot change Pix settings");
await admin("update public.stores set active=true where id=$1", [A]);

const audit = (await admin("select details from public.central_audit_log where action='save_pix_settings'")).rows;
ok(audit.length > 0 && audit.every(item => Object.keys(item.details).sort().join(",") === "enabled,key_type"), "audit records only enable state and key type, never the raw receiver key or name");
assert.deepEqual(await operationalSnapshot(), before, "saving/disabling/re-enabling Pix must not move stock or change orders, sales, receipts or finance"); checks++;
const metadata = (await admin("select n.nspname,p.proname,p.prosecdef,p.proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where (n.nspname='public' and p.proname='tenant_save_pix_settings') or (n.nspname='store_payments_private' and p.proname='save_pix_settings')")).rows;
ok(metadata.find(item => item.nspname === "public").prosecdef === false && metadata.find(item => item.nspname === "store_payments_private").prosecdef === true && metadata.every(item => item.proconfig.some(setting => setting.startsWith("search_path="))), "exposed wrapper is invoker, private implementation has a pinned search path");
await db.close();
console.log(`Pix merchant settings checks passed (${checks} assertions; real Postgres/RLS in memory, no network or production writes).`);
