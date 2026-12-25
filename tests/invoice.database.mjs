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
await db.exec("create policy correction_test_movements_read on public.tenant_stock_movements for select to authenticated using(public.store_role(store_id) in ('owner','superadmin'))");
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
await db.exec(read('supabase/migrations/'+fs.readdirSync('supabase/migrations').find(file=>file.endsWith('_purchase_product_correction.sql'))));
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
// Correct a received and paid purchase without touching its accounting.
await admin(`insert into public.tenant_products(store_id,id,name,category,description,photos,price,cost,stock,active)values
('${A}','right-128','iPhone 13 · 128 GB','Seminovo','Produto correto',array['/products/a.webp'],120000,60000,0,true),
('${A}','right-256','iPhone 13 · 256 GB','Seminovo','Produto correto',array['/products/a2.webp'],150000,70000,0,true)`);
await identity(owner);
const correctionRows=(await one('select public.tenant_operation_ticket_detail($1,$2) as d',[A,id])).d.items.map(item=>({item_id:item.id,from_product_id:item.product_id,product_id:item.product_id==='phone-a'?'right-128':'right-256',quantity:item.quantity,invoice_line:item.product_id==='phone-a'?1:2}));
const correctionRequest=randomUUID(),correctionNote='Correção dos vínculos conferidos com a nota original';
const correct=(rows=correctionRows,request=correctionRequest,revision=0,store=A,ticket=id,note=correctionNote)=>one('select public.tenant_correct_purchase_products($1,$2,$3,$4,$5::jsonb,$6) as revision',[store,ticket,request,revision,JSON.stringify(rows),note]).then(row=>row.revision);
const beforeTicket=await one('select * from public.tenant_operation_tickets where id=$1',[id]);
const beforeFinance=(await db.query('select * from public.tenant_financial_entries order by id')).rows;
const beforeInvoice=await one('select * from public.tenant_purchase_invoices where ticket_id=$1',[id]);
const beforeStocks=(await db.query('select id,stock,price,cost from public.tenant_products where store_id=$1 order by id',[A])).rows;
await identity(null);await deny(()=>correct(),'anonymous correction denied');
await identity(staff);await deny(()=>correct(),'seller correction denied');
await identity(foreign);await deny(()=>correct(),'other store owner correction denied');
await identity(owner);
await deny(()=>correct([{...correctionRows[0],product_id:'phone-b'},correctionRows[1]]),'cross-store destination denied');
await deny(()=>correct([correctionRows[0],correctionRows[0]]),'duplicate item denied');
await deny(()=>correct(correctionRows.slice(0,1)),'omitted item denied');
await deny(()=>correct(correctionRows.map(row=>({...row,quantity:row.quantity+1}))),'quantity change denied');
await deny(()=>correct(correctionRows.map(row=>({...row,from_product_id:'wrong-source'}))),'stale source denied');
await deny(()=>correct(correctionRows.map(row=>({...row,invoice_line:1}))),'repeated XML line denied');
await deny(()=>correct(correctionRows.map(row=>({...row,invoice_line:row.invoice_line===1?2:1}))),'wrong XML source binding denied');
await deny(()=>correct(correctionRows.map(row=>({...row,product_id:row.from_product_id}))),'no-op correction denied');
await deny(()=>correct(correctionRows,randomUUID(),1),'stale revision denied');
// Failure after applying the first sorted delta must roll the entire transaction back.
await admin("update public.tenant_products set stock=0 where store_id=$1 and id='phone-a2'",[A]);await identity(owner);
const zeroStockBaseline=(await db.query('select id,stock from public.tenant_products where store_id=$1 order by id',[A])).rows;
await deny(()=>correct(),'insufficient original stock blocks all transfers');
assert.deepEqual((await db.query('select id,stock from public.tenant_products where store_id=$1 order by id',[A])).rows,zeroStockBaseline);checks++;
check((await one('select products_revision from public.tenant_operation_tickets where id=$1',[id])).products_revision===0,'failed correction does not increment revision');
await admin("update public.tenant_products set stock=11 where store_id=$1 and id='phone-a2'",[A]);await identity(owner);
check(await correct()===1,'correction advances product revision once');
const corrected=(await one('select public.tenant_operation_ticket_detail($1,$2) as d',[A,id])).d;
check(corrected.items.every(item=>item.product_id.startsWith('right-')),'ticket products updated');
check(corrected.invoice.mappings.every(map=>map.product_id.startsWith('right-')&&map.product_name.startsWith('iPhone 13')),'invoice catalog mappings updated');
assert.deepEqual(corrected.invoice.document,beforeInvoice.document);checks++;
check((await one('select xml_original from public.tenant_purchase_invoices where ticket_id=$1',[id])).xml_original===xml,'original XML unchanged after correction');
const expectedStocks=new Map(beforeStocks.map(row=>[row.id,row.stock]));expectedStocks.set('phone-a',20);expectedStocks.set('phone-a2',10);expectedStocks.set('right-128',3);expectedStocks.set('right-256',1);
for(const row of (await db.query('select id,stock,price,cost from public.tenant_products where store_id=$1 order by id',[A])).rows){check(row.stock===expectedStocks.get(row.id),'correct stock '+row.id);const prior=beforeStocks.find(value=>value.id===row.id);check(row.price===prior.price&&row.cost===prior.cost,'catalog pricing preserved '+row.id);}
const afterTicket=await one('select * from public.tenant_operation_tickets where id=$1',[id]);
for(const field of ['status','number','amount','paid_on','financial_entry_id','received_at','received_by','created_at']){assert.deepEqual(afterTicket[field],beforeTicket[field],field+' preserved');checks++;}
assert.deepEqual((await db.query('select * from public.tenant_financial_entries order by id')).rows,beforeFinance);checks++;
const correctionEvent=corrected.events.find(event=>event.action==='correct_products');
check(correctionEvent.actor_id===owner&&correctionEvent.note.includes('Modelo A')&&correctionEvent.note.includes('iPhone 13'),'history records actor, old/new links and reason');
check((await one("select sum(quantity)::integer n from public.tenant_stock_movements where reason like 'Correção dos produtos da compra%'")).n===0,'transfer movements conserve total units');
const movementCount=(await one('select count(*)::integer n from public.tenant_stock_movements')).n;
check(movementCount===6,'two receipt movements and four correction movements recorded');
check(await correct()===1,'retry after ambiguous response returns same result');
check((await one('select count(*)::integer n from public.tenant_stock_movements')).n===movementCount,'retry does not duplicate stock movements');
await deny(()=>correct(correctionRows,correctionRequest,0,A,id,'Motivo alterado na mesma requisição'),'request payload reuse denied');
await deny(()=>correct(correctionRows,randomUUID(),0),'concurrent stale correction denied');
check(await create()===id,'XML reimport after correction returns same purchase');
check((await one('select count(*)::integer n from public.tenant_financial_entries')).n===1,'correction and reimport do not duplicate payment');
await process(id,'receive_stock');await process(id,'pay_purchase');
check((await one("select stock from public.tenant_products where store_id=$1 and id='right-128'",[A])).stock===3,'receipt retry after correction does not add again');
// A later intentional correction requires a fresh revision, not a replay.
const nextRows=corrected.items.map(item=>({item_id:item.id,from_product_id:item.product_id,product_id:item.product_id==='right-128'?'phone-a':'phone-a2',quantity:item.quantity,invoice_line:item.product_id==='right-128'?1:2}));
check(await correct(nextRows,randomUUID(),1)===2,'second correction with fresh revision supported');
check(await correct()===1,'an old retry after a newer correction remains a no-op');
check((await one("select stock from public.tenant_products where store_id=$1 and id='right-128'",[A])).stock===0,'old retry cannot undo newer correction');
const manual=await one('select public.tenant_create_operation_ticket($1,$2::jsonb) as id',[A,JSON.stringify({kind:'purchase',request_id:randomUUID(),party_name:'Fornecedor manual',contact:'',title:'Compra manual',reason:'Compra manual de teste',occurred_on:day,items:[{product_id:'phone-a',quantity:2,unit_amount:10000}]})]);
const manualDetail=async()=> (await one('select public.tenant_operation_ticket_detail($1,$2) as d',[A,manual.id])).d;
const mRows=(await manualDetail()).items.map(item=>({item_id:item.id,from_product_id:item.product_id,product_id:'right-128',quantity:2,invoice_line:null}));
await deny(()=>correct(mRows,randomUUID(),0,A,manual.id),'unreceived purchase denied');
await process(manual.id,'receive_stock');check(await correct(mRows,randomUUID(),0,A,manual.id)===1,'received unpaid manual purchase can be corrected');
check((await manualDetail()).ticket.status==='open'&&!(await manualDetail()).ticket.paid_on,'unpaid status remains unpaid');
await admin('update public.store_memberships set active=false where store_id=$1 and user_id=$2',[A,owner]);await identity(owner);await deny(()=>correct(),'revoked manager cannot retry correction');
await admin('update public.store_memberships set active=true where store_id=$1 and user_id=$2',[A,owner]);await identity(owner);
await deny(()=>db.query('select * from store_payments_private.purchase_product_corrections'),'private retry journal not directly accessible');
const correctionPrivilege=await admin("select has_function_privilege('anon','public.tenant_correct_purchase_products(uuid,uuid,uuid,integer,jsonb,text)','execute') as allowed");check(!correctionPrivilege.rows[0].allowed,'anonymous has no correction RPC access');
await db.close();console.log(`Invoice database checks passed (${checks} assertions; RLS, atomic import and corrections, exact amounts, immutable originals, retry/stale guards and preserved payment; no network).`);
