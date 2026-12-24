import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

// Real PostgreSQL/RLS in memory. No connection, merchant or customer data.
const db = new PGlite();
const read = file => fs.readFileSync(file, 'utf8');
await db.exec(`create role anon;create role authenticated;create schema auth;create schema storage;
create table auth.users(id uuid primary key,email text);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key,bucket_id text,name text);alter table storage.objects enable row level security;`);
for (const file of ['001_admin.sql','002_branding.sql','003_product_validation.sql','005_product_colors.sql','006_product_color_photos.sql','007_battery_health.sql','008_individual_sellers.sql']) await db.exec(read('supabase/migrations/' + file));
await db.exec(read('tests/fixtures/payment-multistore.sql'));
await db.exec(read('tests/fixtures/product-save-multistore.sql'));
for (const suffix of ['_order_payment_plans.sql','_product_card_fee_preferences.sql']) {
  const file = fs.readdirSync('supabase/migrations').find(name => name.endsWith(suffix));
  assert.ok(file, suffix); await db.exec(read('supabase/migrations/' + file));
}
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002';
const owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',staff='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',foreign='cccccccc-cccc-4ccc-8ccc-cccccccccccc',outsider='dddddddd-dddd-4ddd-8ddd-dddddddddddd',superadmin='ffffffff-ffff-4fff-8fff-ffffffffffff';
for (const [id,store,role] of [[owner,A,'owner'],[staff,A,'staff'],[foreign,B,'owner'],[outsider,null,null],[superadmin,A,'superadmin']]) {
 await db.query('insert into auth.users values($1,$2)',[id,id.slice(0,4)+'@example.test']);
 if (store) await db.query('insert into public.store_memberships(store_id,user_id,email,display_name,role,active) values($1,$2,$3,$4,$5,true)',[store,id,id.slice(0,4)+'@example.test','Pessoa local',role]);
}
await db.exec(`insert into public.tenant_products(store_id,id,name,category,description,photos,price,cost,installment,months,stock,active,battery_health,colors,color_photos,warranty) values
('${A}','phone-a-128','Modelo A · 128 GB','Seminovo','Aparelho revisado',array['/products/a.webp'],100000,60000,11000,10,7,true,89,array['Azul'],'{"Azul":"/products/a-blue.webp"}','3 meses'),
('${A}','phone-a-256','Modelo A · 256 GB','Seminovo','Estado desta versão',array['/products/a-256.webp'],140000,70000,15000,10,4,false,94,array['Preto'],'{"Preto":"/products/a-black.webp"}','6 meses'),
('${B}','phone-b','Modelo B · 256 GB','Lacrado','Produto novo',array['/products/b.webp'],200000,120000,null,12,8,true,null,null,null,null);`);
async function identity(id) { await db.exec('reset role'); await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id || '']); await db.exec(id ? 'set role authenticated' : 'set role anon'); }
async function admin(query,args=[]) { await db.exec('reset role'); return db.query(query,args); }
const one = async (query,args=[]) => (await db.query(query,args)).rows[0];
const product = overrides => ({ id:'phone-a-128',name:'Modelo A · 128 GB',category:'Seminovo',description:'Descrição atualizada',photos:['/products/a.webp'],price:100000,cost:60000,installment:11000,months:3,active:true,battery_health:89,colors:['Azul'],color_photos:{Azul:'/products/a-blue.webp'},warranty:'3 meses',...overrides });
const batch = (products=[product()],store=A,privateCall=false) => db.query(`select ${privateCall ? 'store_payments_private.save_product_versions' : 'public.tenant_save_product_versions'}($1,$2::jsonb)`,[store,JSON.stringify(products)]);
let checks=0;
function check(condition,label) { assert.ok(condition,label); checks++; }
async function deny(run,label) { await assert.rejects(run,undefined,label); checks++; }

// Preserve an actual local sale, stock movement and partial payment.
await identity(staff);
const today=(await one('select current_date::text as day')).day;
const order=(await one('select public.tenant_create_order_v2($1,$2,$3,$4,$5::jsonb,$6::jsonb) as id',[A,'Cliente local','47900001111','Teste local',JSON.stringify([{product_id:'phone-a-128',quantity:1}]),JSON.stringify({method:'store_credit',pricing:'cash',installment_count:2,down_payment:20000,first_due_date:today,down_payment_due_date:today})])).id;
await db.query('select public.tenant_transition_order($1,$2,$3)',[A,order,'confirmed']);
const entry=await one('select id from public.tenant_order_installments where order_id=$1 and number=0',[order]);
await db.query('select public.tenant_receive_installment($1,$2,$3::date,$4,$5::uuid)',[A,entry.id,today,'pix','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee']);
const preserved=['tenant_orders','tenant_order_items','tenant_order_events','tenant_order_installments','tenant_order_payments','tenant_financial_entries','tenant_stock_movements','tenant_store_branding','store_memberships','stores'];
async function snapshot(tables) { const result={}; for (const table of tables) result[table]=(await admin(`select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb) as data from public.${table} t`)).rows[0].data; return result; }
const historyBefore=await snapshot(preserved);
const productsBefore=await snapshot(['tenant_products']);
const definitionBefore=(await admin("select pg_get_functiondef('public.tenant_save_product(uuid,jsonb)'::regprocedure) as definition")).rows[0].definition;
const migration=fs.readdirSync('supabase/migrations').find(name=>name.endsWith('_product_capacity_versions.sql'));
assert.ok(migration); await db.exec(read('supabase/migrations/'+migration));
assert.deepEqual(await snapshot(preserved),historyBefore);checks++;
assert.deepEqual(await snapshot(['tenant_products']),productsBefore);checks++;
check((await admin("select pg_get_functiondef('public.tenant_save_product(uuid,jsonb)'::regprocedure) as definition")).rows[0].definition===definitionBefore,'existing single-product API is unchanged');
const permissions=(await admin("select has_function_privilege('anon','public.tenant_save_product_versions(uuid,jsonb)','execute') as anon_public,has_function_privilege('anon','store_payments_private.save_product_versions(uuid,jsonb)','execute') as anon_private,has_function_privilege('authenticated','public.tenant_save_product_versions(uuid,jsonb)','execute') as authenticated_public,(select prosecdef from pg_proc where oid='public.tenant_save_product_versions(uuid,jsonb)'::regprocedure) as public_definer,(select proconfig from pg_proc where oid='store_payments_private.save_product_versions(uuid,jsonb)'::regprocedure) as private_config,(select relrowsecurity from pg_class where oid='public.tenant_products'::regclass) as rls")).rows[0];
check(!permissions.anon_public&&!permissions.anon_private&&permissions.authenticated_public&&!permissions.public_definer&&permissions.rls,'public API is INVOKER, anonymous execution is denied and RLS stays enabled');
check(permissions.private_config.includes('search_path=""'),'privileged helper has an empty search_path');

await identity(null);await deny(()=>batch(),'anonymous cannot save capacities');
await identity(outsider);await deny(()=>batch(),'nonmember cannot save capacities');
await deny(()=>batch(undefined,A,true),'private helper also rejects nonmembers');
await identity(staff);await deny(()=>batch(),'seller cannot mutate product prices');
await deny(()=>batch(undefined,A,true),'seller cannot bypass the API via private helper');
await deny(()=>db.query("update public.tenant_products set price=1 where id='phone-a-128'"),'seller cannot update the base table directly');
await identity(foreign);await deny(()=>batch(),'another store owner cannot change store A');
await deny(()=>batch([product()],B),'an existing product ID cannot be moved across stores');
await identity(owner);await db.exec("set request.jwt.claim.sub=''");await deny(()=>batch(),'authenticated role without a user is rejected');
await identity(owner);

for (const invalid of [null,{},[],Array.from({length:13},(_,i)=>product({id:'many-'+i,name:'Modelo A · '+i+' GB'})),[null],[12],[product({id:3})],[product({id:''})],[product({name:null})],[product({name:''})],[product(),product({name:'Outra versão'})],[product(),product({id:'other-id',name:' MODELO A · 128 GB '})],[product(),product({id:'second',name:'Modelo A · 256 GB',category:'Lacrado'})],[product({category:null})],[product({store_id:B})]]) {
 await deny(()=>batch(invalid),'invalid batch rejected: '+JSON.stringify(invalid));
}
assert.deepEqual(await snapshot(['tenant_products']),productsBefore);checks++;

// Ensure a later validation failure rolls back an earlier valid change or insert.
await identity(owner);
await deny(()=>batch([product({price:123456}),product({id:'z-invalid',name:'Modelo A · 512 GB',photos:[]})]),'a late failure aborts an existing product update');
assert.deepEqual(await snapshot(['tenant_products']),productsBefore);checks++;
await identity(owner);
await deny(()=>batch([product({id:'a-new',name:'Modelo A · 512 GB'}),product({id:'z-invalid',name:'Modelo A · 1 TB',battery_health:101})]),'a late failure also aborts a new version insert');
assert.deepEqual(await snapshot(['tenant_products']),productsBefore);checks++;
await identity(owner);
await deny(()=>batch([product({price:123456}),product({id:'phone-b',name:'Modelo A · 512 GB'})]),'cross-store collision aborts all previous versions in the batch');
assert.deepEqual(await snapshot(['tenant_products']),productsBefore);checks++;

await identity(owner);
const versions=[product({stock:9999,card_fee_bps:500,card_fee_payer:'customer',installment_mode:'automatic',installment:1}),product({id:'new-512',name:'Modelo A · 512 GB',price:200000,stock:9999,battery_health:92,card_fee_bps:500,card_fee_payer:'store',installment_mode:'automatic',installment:1}),product({id:'new-1024',name:'Modelo A · 1 TB',price:300000,stock:9999,battery_health:96,card_fee_bps:475,card_fee_payer:'customer',installment_mode:'manual',installment:12001})];
await batch(versions);
let rows=(await db.query('select * from public.tenant_products where store_id=$1 order by id',[A])).rows;
const byId=id=>rows.find(row=>row.id===id);
check(rows.length===4,'one batch updates an existing version and creates both selected new capacities');
check(Number(byId('phone-a-128').stock)===6,'existing available stock is preserved despite a forged stock field');
check(Number(byId('new-512').stock)===0&&Number(byId('new-1024').stock)===0,'new capacities begin at zero stock; registration cannot invent units');
check(Number(byId('phone-a-128').installment)===35088&&byId('phone-a-128').card_fee_bps===500,'customer fee is recomputed by the server for its capacity');
check(Number(byId('new-512').installment)===66667&&byId('new-512').card_fee_payer==='store','store absorption is computed separately for its capacity');
check(Number(byId('new-1024').installment)===12001&&byId('new-1024').installment_mode==='manual','manual installment value is preserved on its capacity');
check(byId('new-512').battery_health===92&&byId('new-1024').battery_health===96,'used-device battery health remains per version');
check(byId('new-512').description==='Descrição atualizada'&&byId('new-512').color_photos.Azul==='/products/a-blue.webp','shared description and color photos save for selected capacities');
assert.deepEqual(byId('phone-a-256'),productsBefore.tenant_products.find(row=>row.id==='phone-a-256'));checks++;
await batch(versions);
check(Number((await one('select count(*) as count from public.tenant_products where store_id=$1',[A])).count)===4,'retrying the same stable IDs does not create duplicate rows');
check(Number((await one("select stock from public.tenant_products where id='phone-a-128'")).stock)===6,'retries preserve inventory again');
await batch([product({id:'new-512',name:'Modelo A · 512 GB',price:220000})]);
check(Number((await one("select price from public.tenant_products where id='new-512'")).price)===220000,'one selected capacity can be edited without requiring its siblings');
check(Number((await one("select price from public.tenant_products where id='new-1024'")).price)===300000,'unselected sibling pricing remains unchanged');
await db.query('select public.tenant_save_product($1,$2::jsonb)',[A,JSON.stringify(product({price:110000}))]);
check(Number((await one("select price from public.tenant_products where id='phone-a-128'")).price)===110000,'legacy single-version clients remain compatible');
await identity(superadmin);await batch([product({price:120000})]);
check(Number((await one("select price from public.tenant_products where id='phone-a-128'")).price)===120000,'active store superadmin can save a batch');

await admin('update public.store_memberships set active=false where store_id=$1 and user_id=$2',[A,owner]);await identity(owner);await deny(()=>batch(),'revoked owner membership is checked freshly');
await admin('update public.store_memberships set active=true where store_id=$1 and user_id=$2',[A,owner]);
await admin('update public.stores set active=false where id=$1',[A]);await identity(owner);await deny(()=>batch(),'inactive stores cannot save capacities');await admin('update public.stores set active=true where id=$1',[A]);
assert.deepEqual(await snapshot(preserved),historyBefore);checks++;
const foreignRow=(await admin("select * from public.tenant_products where id='phone-b'")).rows[0];
assert.deepEqual(foreignRow,productsBefore.tenant_products.find(row=>row.id==='phone-b'));checks++;
await db.close();
console.log(`Product capacity database checks passed (${checks} assertions; real PostgreSQL/RLS, atomic batches, independent pricing, preserved stock and sales history; no network).`);
