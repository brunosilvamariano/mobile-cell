import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

// Real PostgreSQL/RLS in memory; no remote connection or real merchant/customer data.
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
await db.exec('revoke all on function public.tenant_save_product(uuid,jsonb) from public,anon;grant execute on function public.tenant_save_product(uuid,jsonb) to authenticated;');
const paymentsMigration = fs.readdirSync('supabase/migrations').find(name => name.endsWith('_order_payment_plans.sql'));
await db.exec(read('supabase/migrations/' + paymentsMigration));
await db.exec(`create view public.store_catalog as select store_id,id,name,category,description,photos,price,installment,months,warranty,colors,color_photos,battery_health from public.tenant_products where active;
create view public.tenant_staff_products with(security_barrier=true) as select store_id,id,name,category,description,photos,price,0::bigint as cost,installment,months,warranty,stock,active,colors,color_photos,battery_health from public.tenant_products where public.store_role(store_id) is not null;
revoke all on public.store_catalog,public.tenant_staff_products from public,anon,authenticated;
grant select on public.store_catalog to anon,authenticated;grant select on public.tenant_staff_products to authenticated;`);
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002';
const owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',staff='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',foreign='cccccccc-cccc-4ccc-8ccc-cccccccccccc',outsider='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
for (const [id,store,role] of [[owner,A,'owner'],[staff,A,'staff'],[foreign,B,'owner'],[outsider,null,null]]) {
 await db.query('insert into auth.users values($1,$2)',[id,id.slice(0,4)+'@example.test']);
 if (store) await db.query('insert into public.store_memberships(store_id,user_id,email,display_name,role,active)values($1,$2,$3,$4,$5,true)',[store,id,id.slice(0,4)+'@example.test','Pessoa local',role]);
}
await db.exec(`insert into public.tenant_products(store_id,id,name,category,description,photos,price,cost,installment,months,stock,active,battery_health,colors,color_photos,warranty)values
('${A}','phone-a','Modelo A · 128 GB','Seminovo','Aparelho revisado',array['/products/a.webp'],100000,60000,11000,10,7,true,89,array['Azul'],'{"Azul":"/products/a-blue.webp"}', '3 meses'),
('${B}','phone-b','Modelo B · 256 GB','Lacrado','Produto novo',array['/products/b.webp'],200000,120000,null,12,8,true,null,null,null,null);`);
async function identity(id) { await db.exec('reset role'); await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id || '']); await db.exec(id ? 'set role authenticated' : 'set role anon'); }
async function admin(query,args=[]) { await db.exec('reset role'); return db.query(query,args); }
const one = async (query,args=[]) => (await db.query(query,args)).rows[0];
const product = overrides => ({ id:'phone-a',name:'Modelo A · 128 GB',category:'Seminovo',description:'Aparelho revisado',photos:['/products/a.webp'],price:100000,cost:60000,installment:11000,months:3,active:true,battery_health:89,colors:['Azul'],color_photos:{Azul:'/products/a-blue.webp'},warranty:'3 meses',...overrides });
const save = (data={},store=A,privateCall=false) => db.query(`select ${privateCall ? 'store_payments_private.save_product' : 'public.tenant_save_product'}($1,$2::jsonb)`,[store,JSON.stringify(product(data))]);
let checks=0;
function check(condition,label) { assert.ok(condition,label); checks++; }
async function deny(run,label) { await assert.rejects(run,undefined,label); checks++; }

// Preserve a genuine local partial receipt across the additive schema change.
await identity(staff);
const today=(await one('select current_date::text as day')).day;
const order=(await one('select public.tenant_create_order_v2($1,$2,$3,$4,$5::jsonb,$6::jsonb) as id',[A,'Cliente local','47900001111','Teste local',JSON.stringify([{product_id:'phone-a',quantity:1}]),JSON.stringify({method:'store_credit',pricing:'cash',installment_count:2,down_payment:20000,first_due_date:today,down_payment_due_date:today})])).id;
await db.query('select public.tenant_transition_order($1,$2,$3)',[A,order,'confirmed']);
const entry=await one('select id from public.tenant_order_installments where order_id=$1 and number=0',[order]);
await db.query('select public.tenant_receive_installment($1,$2,$3::date,$4,$5::uuid)',[A,entry.id,today,'pix','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee']);
const preserved=['tenant_orders','tenant_order_items','tenant_order_events','tenant_order_installments','tenant_order_payments','tenant_financial_entries','tenant_stock_movements','tenant_store_branding','store_memberships','stores'];
async function snapshot() { const result={}; for (const table of preserved) result[table]=(await admin(`select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb) as data from public.${table} t`)).rows[0].data; return result; }
const before=await snapshot();
const productsBefore=(await admin('select to_jsonb(t) as data from public.tenant_products t order by id')).rows.map(row=>row.data);
const migration=fs.readdirSync('supabase/migrations').find(name=>name.endsWith('_product_card_fee_preferences.sql'));
assert.ok(migration); await db.exec(read('supabase/migrations/'+migration));
assert.deepEqual(await snapshot(),before);checks++;
assert.deepEqual((await admin("select to_jsonb(t)-'card_fee_bps'-'card_fee_payer'-'installment_mode' as data from public.tenant_products t order by id")).rows.map(row=>row.data),productsBefore);checks++;
check((await admin("select bool_and(card_fee_bps=0 and card_fee_payer='store' and installment_mode='manual') as ok from public.tenant_products")).rows[0].ok,'existing products retain manual pricing with zero additional fee');
const permissions=(await admin("select has_function_privilege('anon','public.tenant_save_product(uuid,jsonb)','execute') as anon_public,has_function_privilege('anon','store_payments_private.save_product(uuid,jsonb)','execute') as anon_private,(select prosecdef from pg_proc where oid='public.tenant_save_product(uuid,jsonb)'::regprocedure) as public_definer,(select proconfig from pg_proc where oid='store_payments_private.save_product(uuid,jsonb)'::regprocedure) as private_config,(select relrowsecurity from pg_class where oid='public.tenant_products'::regclass) as rls")).rows[0];
check(!permissions.anon_public&&!permissions.anon_private&&!permissions.public_definer&&permissions.rls,'public API stays INVOKER, anonymous execution denied and product RLS remains enabled');
check(permissions.private_config.includes('search_path=""'),'privileged implementation has an empty search_path');

await identity(null); await deny(()=>save(),'anonymous cannot save');
await identity(outsider); await deny(()=>save(),'nonmember cannot save');
await identity(staff); await deny(()=>save(),'seller cannot change pricing'); await deny(()=>save({},A,true),'private function also validates seller role');
check((await db.query('select * from public.tenant_products')).rows.length===0,'seller cannot read owner pricing metadata from the base table');
const staffProduct=await one("select * from public.tenant_staff_products where id='phone-a'");
for (const field of ['card_fee_bps','card_fee_payer','installment_mode']) check(!Object.hasOwn(staffProduct,field),'staff projection excludes '+field);
await identity(foreign); await deny(()=>save(),'owner of another store cannot save A');
await deny(()=>save({id:'phone-a'},B),'global product ID cannot move across stores');
check((await db.query('select * from public.tenant_products where store_id=$1',[A])).rows.length===0,'foreign store cannot read A pricing');
await identity(owner); await deny(()=>save({store_id:B}),'payload cannot redirect store');
await db.exec("set request.jwt.claim.sub=''"); await deny(()=>save(),'authenticated role without a user cannot save');
await identity(owner);

await save({card_fee_bps:500,card_fee_payer:'customer',installment_mode:'automatic',installment:1});
let row=await one("select * from public.tenant_products where id='phone-a'");
check(Number(row.installment)===35088&&row.card_fee_bps===500&&row.card_fee_payer==='customer'&&row.installment_mode==='automatic','5% customer repasse is recomputed as 3 x R$350,88, ignoring a forged client amount');
check(Number(row.stock)===6&&Number(row.cost)===60000&&row.photos[0]==='/products/a.webp'&&row.battery_health===89,'pricing save preserves stock, cost, images and device data');
await save({price:200000,months:10,installment:1});
row=await one("select * from public.tenant_products where id='phone-a'");
check(Number(row.installment)===21053&&row.card_fee_bps===500&&row.card_fee_payer==='customer'&&row.installment_mode==='automatic','legacy clients omitting preferences retain stored fee/mode and trigger automatic repricing');
await save({card_fee_payer:'store',installment:99999});
row=await one("select * from public.tenant_products where id='phone-a'");
check(Number(row.installment)===33334&&row.card_fee_bps===500&&row.card_fee_payer==='store','store absorption leaves gross total at base price plus uniform-cent rounding');
await save({installment_mode:'manual',card_fee_bps:475,card_fee_payer:'customer',installment:39999});
row=await one("select * from public.tenant_products where id='phone-a'");
check(Number(row.installment)===39999&&row.card_fee_bps===475,'manual amount is not replaced by a fee calculation');
await save({installment:null}); check((await one("select installment from public.tenant_products where id='phone-a'")).installment===null,'manual consultation can keep no installment');
await save({installment_mode:'automatic',price:null,installment:12345}); check((await one("select installment from public.tenant_products where id='phone-a'")).installment===null,'automatic consultation never fabricates an installment without price');

const invalidPrefs=[{card_fee_bps:-1},{card_fee_bps:10000},{card_fee_bps:5.5},{card_fee_bps:'500'},{card_fee_bps:null},{card_fee_payer:'other'},{card_fee_payer:null},{installment_mode:'other'},{installment_mode:null},{installment_mode:'automatic',months:0},{installment_mode:'automatic',months:49},{installment_mode:'automatic',months:1.5},{installment_mode:'automatic',price:1,months:2},{installment_mode:'automatic',price:9000000000000,months:48,card_fee_bps:9999,card_fee_payer:'customer'}];
for (const invalid of invalidPrefs) await deny(()=>save(invalid),'invalid fee or plan is rejected: '+JSON.stringify(invalid));
for (const invalid of [{photos:[]},{photos:[12]},{colors:['']},{color_photos:{Azul:'http://unsafe.test/a.webp'}},{battery_health:101},{name:'x'.repeat(81)},{warranty:'x'.repeat(81)},{description:'x'.repeat(1201)},{cost:-1},{installment_mode:'manual',installment:0}]) await deny(()=>save(invalid),'pre-existing validation remains active');
await save({installment_mode:'automatic',card_fee_payer:'customer',card_fee_bps:0,price:29,months:1}); check(Number((await one("select installment from public.tenant_products where id='phone-a'")).installment)===29,'small exact centavos stay intact');
await save({installment_mode:'automatic',card_fee_payer:'customer',card_fee_bps:9999,price:100,months:1}); check(Number((await one("select installment from public.tenant_products where id='phone-a'")).installment)===1000000,'99.99% boundary uses exact numeric gross-up without integer overflow');
await deny(()=>db.query("update public.tenant_products set card_fee_bps=99 where id='phone-a'"),'direct owner writes remain forbidden');
await identity(null); const publicProduct=await one("select * from public.store_catalog where id='phone-a'");
for (const field of ['card_fee_bps','card_fee_payer','installment_mode']) check(!Object.hasOwn(publicProduct,field),'public catalog excludes '+field);
await identity(owner); await admin('update public.store_memberships set active=false where store_id=$1 and user_id=$2',[A,owner]); await identity(owner); await deny(()=>save(),'revoked membership is checked freshly');
await admin('update public.store_memberships set active=true where store_id=$1 and user_id=$2',[A,owner]);
await admin('update public.stores set active=false where id=$1',[A]); await identity(owner); await deny(()=>save(),'inactive store cannot save pricing'); await admin('update public.stores set active=true where id=$1',[A]);
assert.deepEqual(await snapshot(),before);checks++;
// Future orders use the saved final catalog price; no fee is silently deducted from the ledger.
await identity(owner);
await save({installment_mode:'automatic',card_fee_payer:'customer',card_fee_bps:500});
const future=(await one('select public.tenant_create_order_v2($1,$2,$3,$4,$5::jsonb,$6::jsonb) as id',[A,'Outro cliente local','47900002222','Somente teste',JSON.stringify([{product_id:'phone-a',quantity:1}]),JSON.stringify({method:'credit',pricing:'catalog_installment',installment_count:3,down_payment:0,first_due_date:today})])).id;
const futureRow=await one('select total,cash_total,status from public.tenant_orders where id=$1',[future]);
check(Number(futureRow.total)===105264&&Number(futureRow.cash_total)===100000&&futureRow.status==='pending','future card order uses R$1052,64 final catalog amount and retains R$1000 cash reference');
check(Number((await one('select count(*) as count from public.tenant_financial_entries where order_id=$1',[future])).count)===0,'saving fee and creating an order do not invent receipts or bank fees');
const priorIncome=(await admin('select amount from public.tenant_financial_entries where order_id=$1',[order])).rows;
check(priorIncome.length===1&&Number(priorIncome[0].amount)===20000,'old partial receipts remain gross amounts without an automatic MDR deduction');
await db.close(); console.log(`Product card fee database checks passed (${checks} assertions; real PostgreSQL/RLS, exact pricing, preserved operational history and private metadata; no network).`);
