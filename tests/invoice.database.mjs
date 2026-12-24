import assert from 'node:assert/strict';
import fs from 'node:fs';
import {randomUUID} from 'node:crypto';
import {argv} from 'node:process';
import {PGlite} from '@electric-sql/pglite';

// Real PostgreSQL and row-level authorization, entirely in memory.
const db=new PGlite(),read=file=>fs.readFileSync(file,'utf8');
await db.exec(`create role anon;create role authenticated;create schema auth;create schema storage;
create table auth.users(id uuid primary key,email text);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key,bucket_id text,name text);alter table storage.objects enable row level security;`);
for(const file of ['001_admin.sql','002_branding.sql','003_product_validation.sql','005_product_colors.sql','006_product_color_photos.sql','007_battery_health.sql','008_individual_sellers.sql'])await db.exec(read('supabase/migrations/'+file));
await db.exec(read('tests/fixtures/payment-multistore.sql'));
// Production already has this composite unique constraint; preserve its identity.
const preexistingUnique=!argv.includes('--without-existing-unique');
if(preexistingUnique)await db.exec('alter table public.tenant_order_items add unique(store_id,id)');
await db.exec(read('supabase/migrations/'+fs.readdirSync('supabase/migrations').find(file=>file.endsWith('_order_payment_plans.sql'))));
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002';
const owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',staff='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',foreign='cccccccc-cccc-4ccc-8ccc-cccccccccccc',otherStaff='dddddddd-dddd-4ddd-8ddd-dddddddddddd',outsider='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
for(const[id,store,role]of[[owner,A,'owner'],[staff,A,'staff'],[foreign,B,'owner'],[otherStaff,A,'staff'],[outsider,null,null]]){
 await db.query('insert into auth.users values($1,$2)',[id,id.slice(0,4)+'@example.test']);
 if(store)await db.query('insert into public.store_memberships(store_id,user_id,email,display_name,role,active)values($1,$2,$3,$4,$5,true)',[store,id,id.slice(0,4)+'@example.test',id===staff?'Vendedor local':'Gestor local',role]);
}
await db.exec(`insert into public.tenant_products(store_id,id,name,category,description,photos,price,cost,stock,active)values
('${A}','phone-a','Modelo A · 128 GB','Seminovo','Produto local',array['/products/a.webp'],100000,60000,20,true),
('${A}','phone-a2','Modelo A · 256 GB','Seminovo','Produto local',array['/products/a2.webp'],140000,70000,10,true),
('${B}','phone-b','Modelo B','Lacrado','Produto local',array['/products/b.webp'],200000,120000,8,true);`);
let checks=0;
function check(value,message){assert.ok(value,message);checks++;}
async function deny(run,message){await assert.rejects(run,undefined,message);checks++;}
async function identity(id){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id||'']);await db.exec(id?'set role authenticated':'set role anon');}
async function admin(query,args=[]){await db.exec('reset role');return db.query(query,args);}
const one=async(query,args=[])=>(await db.query(query,args)).rows[0];
const day=(await one("select (now() at time zone 'America/Sao_Paulo')::date::text as day")).day;
const operationMigration=fs.readdirSync('supabase/migrations').find(file=>file.endsWith('_operation_tickets.sql'));
const invoiceMigration=fs.readdirSync('supabase/migrations').find(file=>file.endsWith('_purchase_invoice_import.sql'));
await db.exec(read('supabase/migrations/'+operationMigration));await db.exec(read('supabase/migrations/'+invoiceMigration));
const {load}=await import('./invoice.xml.mjs');const {invoiceXml}=await import('./fixtures/invoice.sample.mjs');
const {parseInvoiceXml}=load('src/features/admin/invoices/invoice-xml.ts');
const xml=invoiceXml(day),document=parseInvoiceXml(xml),mapping=[{line:1,product_id:'phone-a',stock_quantity:3},{line:2,product_id:'phone-a2',stock_quantity:1}];
const create=(doc=document,source=xml,maps=mapping,store=A)=>one('select public.tenant_import_purchase_invoice($1,$2::jsonb,$3,$4::jsonb,$5)as id',[store,JSON.stringify(doc),source,JSON.stringify(maps),'Compra conferida no teste local']).then(row=>row.id);
const process=async(id,action)=>db.query('select public.tenant_process_operation_ticket($1,$2,$3,$4,$5::date)',[A,id,action,'Conferência de teste local',day]);
const baseline=(await admin('select id,stock,price,cost from public.tenant_products order by store_id,id')).rows;
await identity(null);await deny(()=>create(),'anonymous import denied');
await identity(staff);await deny(()=>create(),'staff import denied');
await identity(foreign);await deny(()=>create(),'other store owner cannot import here');
await identity(owner);
await deny(()=>create(document,xml,[{...mapping[0],product_id:'phone-b'},mapping[1]]),'foreign product rejects entire invoice');
check((await one('select count(*)::integer n from public.tenant_operation_tickets')).n===0,'bad mapping rolls back ticket and counter');
await deny(()=>create({...document,total:150000}),'changed invoice total rejected');
await deny(()=>create({...document,items:[{...document.items[0],product_total:90000},document.items[1]]}),'inconsistent item totals rejected');
await deny(()=>create(document,xml,[mapping[0],{...mapping[1],stock_quantity:0}]),'zero stock units rejected');
await deny(()=>create(document,xml,[mapping[0],{...mapping[1],line:1}]),'duplicate mappings rejected');
await deny(()=>create(document,'<!DOCTYPE x>'+xml),'DTD is not stored');
const id=await create();check(await create()===id,'retry returns same protocol');
check((await one('select count(*)::integer n from public.tenant_purchase_invoices')).n===1,'one invoice per access key per store');
check((await one('select amount from public.tenant_operation_tickets where id=$1',[id])).amount===164000,'purchase stores invoice total including discounts/freight/IPI');
check((await one('select count(*)::integer n from public.tenant_financial_entries')).n===0,'import alone does not record payment');
assert.deepEqual((await admin('select id,stock,price,cost from public.tenant_products order by store_id,id')).rows,baseline);checks++;
await identity(owner);const saved=await one('select * from public.tenant_purchase_invoices where ticket_id=$1',[id]);
check(saved.xml_original===xml&&saved.document.items[0].unit_price==='333.3333333333','original XML and decimal precision retained');
check(saved.document.items[0].product_total===100000&&saved.document.totals.vDesc===1000,'exact item totals and discounts retained');
const detail=(await one('select public.tenant_operation_ticket_detail($1,$2) as d',[A,id])).d;
check(detail.invoice.document.total===164000&&!('xml_original' in detail.invoice),'detail includes scoped metadata without full XML payload');
check(detail.invoice.mappings[0].product_name==='Modelo A · 128 GB','catalog names are snapshotted by database');
await deny(()=>db.query("update public.tenant_purchase_invoices set access_key=$1 where ticket_id=$2",['1'.repeat(44),id]),'direct invoice edits denied');
await deny(()=>db.query('delete from public.tenant_purchase_invoices where ticket_id=$1',[id]),'original document cannot be deleted by manager');
await identity(staff);check((await db.query('select * from public.tenant_purchase_invoices')).rows.length===0,'staff cannot read original invoices or supplier costs');
await deny(()=>db.query('select public.tenant_operation_ticket_detail($1,$2)',[A,id]),'staff cannot open purchase detail');
await identity(foreign);check((await db.query('select * from public.tenant_purchase_invoices')).rows.length===0,'other store cannot read document');
await identity(owner);await process(id,'receive_stock');await process(id,'receive_stock');
check((await one("select stock from public.tenant_products where store_id=$1 and id='phone-a'",[A])).stock===23,'confirmed receipt adds exactly three units once');
check((await one("select stock from public.tenant_products where store_id=$1 and id='phone-a2'",[A])).stock===11,'second item quantity preserved');
await process(id,'pay_purchase');await process(id,'pay_purchase');
check((await one('select amount from public.tenant_financial_entries')).amount===164000,'financial expense equals full invoice total, never rounded units');
check((await one('select count(*)::integer n from public.tenant_financial_entries')).n===1,'repeated confirmation creates one expense');
check((await one('select status from public.tenant_operation_tickets where id=$1',[id])).status==='resolved','receipt and payment complete purchase');
check(await create()===id,'reimport after completion does not reopen operation');
check((await one("select stock from public.tenant_products where store_id=$1 and id='phone-a'",[A])).stock===23,'reimport does not duplicate stock');
await deny(()=>create({...document,number:'124'}),'same key with changed document rejected');
const finance=(await one('select public.tenant_finance_report($1) as r',[A])).r;
check(finance.expense===164000&&finance.entries[0].ticket_id===id,'financial report links invoice purchase protocol');
const separate=await create(document,xml,[{line:1,product_id:'phone-b',stock_quantity:3},{line:2,product_id:'phone-b',stock_quantity:1}],B).catch(()=>null);
check(separate===null,'owner A cannot import same XML into store B');
await identity(foreign);const bId=await create(document,xml,[{line:1,product_id:'phone-b',stock_quantity:3},{line:2,product_id:'phone-b',stock_quantity:1}],B);
check(bId!==id,'same access key is isolated by store');
await identity(owner);await admin('update public.store_memberships set active=false where store_id=$1 and user_id=$2',[A,owner]);await identity(owner);await deny(()=>create(),'revoked owner cannot retry');
await admin('update public.store_memberships set active=true where store_id=$1 and user_id=$2',[A,owner]);
const privilege=await admin("select has_function_privilege('anon','public.tenant_import_purchase_invoice(uuid,jsonb,text,jsonb,text)','execute') as allowed");check(!privilege.rows[0].allowed,'anonymous has no import RPC access');
await db.close();console.log(`Invoice database checks passed (${checks} assertions; RLS, atomic import, exact amounts, immutable originals, duplicate protection and separate stock/payment confirmations; no network).`);
