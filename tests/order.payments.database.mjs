import assert from 'node:assert/strict';
import fs from 'node:fs';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';

// Real Postgres functions, grants and RLS in memory. No production connections.
const db=new PGlite();
await db.exec(`create role anon;create role authenticated;create schema auth;create schema storage;
create table auth.users(id uuid primary key,email text);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key,bucket_id text,name text);alter table storage.objects enable row level security;`);
for(const file of ['001_admin.sql','002_branding.sql','003_product_validation.sql','005_product_colors.sql','006_product_color_photos.sql','007_battery_health.sql','008_individual_sellers.sql'])await db.exec(fs.readFileSync('supabase/migrations/'+file,'utf8'));
await db.exec(fs.readFileSync('tests/fixtures/payment-multistore.sql','utf8'));

const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002';
const owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',staff='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',peer='cccccccc-cccc-4ccc-8ccc-cccccccccccc',foreign='dddddddd-dddd-4ddd-8ddd-dddddddddddd',outsider='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
for(const [id,name,store,role]of [[owner,'Gestor A',A,'owner'],[staff,'Vendedor A',A,'staff'],[peer,'Outro vendedor',A,'staff'],[foreign,'Gestor B',B,'owner'],[outsider,'Sem acesso',null,null]]){
 await db.query('insert into auth.users values($1,$2)',[id,id.slice(0,4)+'@example.test']);
 if(store)await db.query('insert into public.store_memberships(store_id,user_id,email,display_name,role,active)values($1,$2,$3,$4,$5,true)',[store,id,id.slice(0,4)+'@example.test',name,role]);
}
await db.exec(`insert into public.tenant_products(store_id,id,name,category,photos,price,cost,installment,months,stock,active)values
('${A}','phone-a','Modelo A · 128 GB','Seminovo',array['/products/a.webp'],10001,4321,1001,12,100,true),
('${B}','phone-b','Modelo B · 256 GB','Lacrado',array['/products/b.webp'],20000,7890,null,12,100,true),
('${A}','legacy-long','${'L'.repeat(100)}','Lacrado',array['/products/long.webp'],100,0,null,12,0,false);
update public.tenant_store_branding set display_name='Loja A',address='Rua da loja',city='Cidade A',phone='5511999999999';`);
await db.exec(fs.readFileSync('supabase/migrations/20261223233238_order_payment_plans.sql','utf8'));
let checks=0;
const check=(condition,label)=>{assert.ok(condition,label);checks++;};
async function identity(id){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id||'']);await db.exec(id?'set role authenticated':'set role anon');}
async function admin(sql,args=[]){await db.exec('reset role');return db.query(sql,args);}
async function deny(sql,args,label){await assert.rejects(()=>db.query(sql,args),undefined,label);checks++;}
const one=async(sql,args=[])=>((await db.query(sql,args)).rows[0]);
const now=(await one('select current_date::text as today,extract(year from current_date)::integer+1 as nextyear')).today;
const year=(await one('select extract(year from current_date)::integer+1 as y')).y;
const first=`${year}-01-31`;
const payment=(overrides={})=>({method:'store_credit',pricing:'cash',installment_count:3,down_payment:2001,first_due_date:first,...overrides});
async function create(plan=payment(),store=A,product='phone-a',quantity=1){return(await one('select public.tenant_create_order_v2($1,$2,$3,$4,$5::jsonb,$6::jsonb) as id',[store,'Cliente local','47999991234','Atendimento de teste',JSON.stringify([{product_id:product,quantity}]),JSON.stringify(plan)])).id;}
async function receive(installment,method='pix',request=randomUUID(),store=A,date=now){return(await one('select public.tenant_receive_installment($1,$2,$3::date,$4,$5) as id',[store,installment,date,method,request])).id;}
const transition=(order,status,store=A)=>db.query('select public.tenant_transition_order($1,$2,$3)',[store,order,status]);
const voidPayment=(id,reason='Correção de recebimento',store=A)=>db.query('select public.tenant_void_order_payment($1,$2,$3)',[store,id,reason]);

await identity(null);
await deny('select * from public.tenant_order_payments',[],'anonymous cannot read payments');
await deny('select public.tenant_create_order_v2($1,$2,$3,$4,$5::jsonb,$6::jsonb)',[A,'Cliente','47999999999','',JSON.stringify([{product_id:'phone-a',quantity:1}]),JSON.stringify(payment())],'anonymous cannot create a plan');
await identity(outsider);
await deny('select public.tenant_create_order_v2($1,$2,$3,$4,$5::jsonb,$6::jsonb)',[A,'Cliente','47999999999','',JSON.stringify([{product_id:'phone-a',quantity:1}]),JSON.stringify(payment())],'nonmember cannot create a plan');
check((await db.query('select * from public.tenant_order_payments')).rows.length===0,'nonmember sees no payments');

await identity(staff);
const order=await create();
const orderRow=await one('select * from public.tenant_orders where id=$1',[order]);
check(orderRow.status==='pending'&&orderRow.created_by===staff&&orderRow.seller_name==='Vendedor A','order ownership is recorded by the database');
check(Number(orderRow.cash_total)===10001&&Number(orderRow.total)===10001,'server calculates cash total from products');
const schedule=(await db.query('select *,due_date::text as date_text from public.tenant_order_installments where order_id=$1 order by number',[order])).rows;
assert.deepEqual(schedule.map(row=>Number(row.amount)),[2001,2667,2667,2666]);checks++;
assert.deepEqual(schedule.slice(1).map(row=>row.date_text),[first,`${year}-02-${year%4===0?'29':'28'}`,`${year}-03-31`]);checks++;
check((await db.query('select * from public.tenant_order_payments where order_id=$1',[order])).rows.length===0,'creating a down payment never fabricates a received payment');
await assert.rejects(()=>receive(schedule[0].id));checks++;
await transition(order,'confirmed');await transition(order,'confirmed');
check(Number((await admin("select stock from public.tenant_products where id='phone-a'")).rows[0].stock)===99,'confirmation deducts stock once');
await identity(staff);
await deny('select public.tenant_transition_order($1,$2,$3)',[A,order,'paid'],'planned orders cannot bypass installment settlement');
await deny('insert into public.tenant_order_payments(id) values(gen_random_uuid())',[],'authenticated clients cannot directly create receipts');
const request=randomUUID(),firstPayment=await receive(schedule[0].id,'cash',request);
check(await receive(schedule[0].id,'cash',request)===firstPayment,'same idempotency token returns the same payment');
await assert.rejects(()=>receive(schedule[0].id,'cash'));checks++;
await deny('select public.tenant_receive_installment($1,$2,$3::date,$4,$5)',[A,schedule[1].id,now,'cash',request],'idempotency token cannot be used for another installment');
let receipt=(await one('select receipt from public.tenant_order_payments where id=$1',[firstPayment])).receipt;
check(receipt.order.seller_name==='Vendedor A'&&receipt.payment.receiver_name==='Vendedor A'&&receipt.store.name==='Loja A','receipt snapshots store, seller and receiver');
check(receipt.payment.amount===2001&&receipt.paid_total===2001&&receipt.balance===8000,'receipt snapshots the actual payment and remaining balance');
check(!/unit_cost|4321|cost|store_id/.test(JSON.stringify(receipt)),'receipt excludes inventory costs and internal tenant fields');
await deny('update public.tenant_order_payments set amount=1 where id=$1',[firstPayment],'clients cannot alter payment evidence');
await deny('delete from public.tenant_order_payments where id=$1',[firstPayment],'clients cannot delete payment evidence');
await assert.rejects(()=>voidPayment(firstPayment));checks++;
await identity(peer);
check((await db.query('select * from public.tenant_order_installments where order_id=$1',[order])).rows.length===0,'another seller cannot read the schedule');
check((await db.query('select * from public.tenant_order_payments where order_id=$1',[order])).rows.length===0,'another seller cannot read customer receipts');
await assert.rejects(()=>receive(schedule[1].id));checks++;
await identity(foreign);
check((await db.query('select * from public.tenant_order_payments where store_id=$1',[A])).rows.length===0,'another store cannot read payments');
await assert.rejects(()=>receive(schedule[1].id,'pix',randomUUID(),A));checks++;
await identity(staff);
await assert.rejects(()=>receive(schedule[1].id,'pix',randomUUID(),B));checks++;
const middle=await receive(schedule[1].id);
await identity(owner);
const next=await receive(schedule[2].id),last=await receive(schedule[3].id);
check((await one('select status from public.tenant_orders where id=$1',[order])).status==='paid','last installment marks the order paid');
check(Number((await one("select sum(amount) as total from public.tenant_financial_entries where order_id=$1 and kind='income'",[order])).total)===10001,'every payment creates exactly its own income entry');
check((await one('select receipt from public.tenant_order_payments where id=$1',[last])).receipt.payment.receiver_name==='Gestor A','receipt distinguishes the receiver from the seller');
await assert.rejects(()=>transition(order,'cancelled'));checks++;
await voidPayment(firstPayment);await voidPayment(firstPayment);
check((await one('select status from public.tenant_orders where id=$1',[order])).status==='confirmed','voiding a paid order reopens the remaining balance');
check((await one("select count(*)::integer as count from public.tenant_financial_entries where payment_id=$1 and kind='expense'",[firstPayment])).count===1,'retrying a void cannot duplicate the reversal');
assert.deepEqual((await one('select receipt from public.tenant_order_payments where id=$1',[firstPayment])).receipt,receipt);checks++;
await identity(staff);
const replacement=await receive(schedule[0].id,'pix');
check(replacement!==firstPayment,'a corrected payment gets new evidence without deleting the old receipt');
await identity(owner);
for(const id of [middle,next,last,replacement])await voidPayment(id);
await transition(order,'cancelled');await transition(order,'cancelled');
check(Number((await admin("select stock from public.tenant_products where id='phone-a'")).rows[0].stock)===100,'cancellation returns stock exactly once after reversals');
await identity(owner);
check(Number((await one("select sum(case when kind='income' then amount else -amount end) as balance from public.tenant_financial_entries where order_id=$1",[order])).balance)===0,'complete reversal has a zero financial balance');

// Card installments are metadata, not N monthly debts owed to the store.
await identity(staff);
const card=await create(payment({method:'credit',pricing:'catalog_installment',installment_count:12,down_payment:2012}));
const cardRows=(await db.query('select * from public.tenant_order_installments where order_id=$1 order by number',[card])).rows;
assert.deepEqual(cardRows.map(row=>Number(row.amount)),[2012,10000]);checks++;
check(Number((await one('select total from public.tenant_orders where id=$1',[card])).total)===12012,'catalog installment total is computed from product terms');
await transition(card,'confirmed');await receive(cardRows[0].id,'cash');
await assert.rejects(()=>receive(cardRows[1].id,'pix'));checks++;
await receive(cardRows[1].id,'credit');
check((await one('select status from public.tenant_orders where id=$1',[card])).status==='paid','one card-machine transaction settles the card balance');

const invalidPlans=[payment({installment_count:0}),payment({installment_count:49}),payment({method:'pix',installment_count:3}),payment({method:'cash',installment_count:1,down_payment:1}),payment({down_payment:10001}),payment({down_payment:-1}),payment({pricing:'override',total:1}),payment({method:'fake'}),payment({first_due_date:'2027-02-30'}),payment({first_due_date:'1900-01-01'}),payment({installment_count:'1.5'}),payment({down_payment:'1.5'})];
for(const plan of invalidPlans){await assert.rejects(()=>create(plan));checks++;}
const existingCount=(await one('select count(*)::integer as count from public.tenant_orders')).count;
await assert.rejects(()=>create(payment(),A,'phone-b'));checks++;
check((await one('select count(*)::integer as count from public.tenant_orders')).count===existingCount,'invalid foreign products roll back the full order');
const cash=await create(payment({method:'pix',installment_count:1,down_payment:0}));
await transition(cash,'confirmed');
const cashInstallment=(await one('select id from public.tenant_order_installments where order_id=$1',[cash])).id;
await assert.rejects(()=>receive(cashInstallment,'pix',randomUUID(),A,`${Number(now.slice(0,4))+1}-01-01`));checks++;
await receive(cashInstallment,'pix');
const createRequest=randomUUID(),retryPlan=payment({request_id:createRequest});
const retriedOrder=await create(retryPlan);
check(await create({...retryPlan,down_payment:3000})===retriedOrder,'retrying creation returns the original order without rewriting it');
check(Number((await one('select down_payment from public.tenant_orders where id=$1',[retriedOrder])).down_payment)===2001,'creation retry preserves the originally confirmed plan');
await identity(peer);
const peerRetry=await create(retryPlan);
check(peerRetry!==retriedOrder,'creation idempotency is scoped to the seller as well as the store');
await identity(staff);
const partialRollback=(await one('select count(*)::integer as count from public.tenant_orders')).count;
await assert.rejects(()=>create(payment({pricing:'catalog_installment',down_payment:13000})));checks++;
check((await one('select count(*)::integer as count from public.tenant_orders')).count===partialRollback,'invalid payment amounts roll back order and item creation');
await identity(owner);
const legacy=(await one('select public.tenant_create_order($1,$2,$3,$4,$5::jsonb) as id',[A,'Cliente antigo','47999990000','',JSON.stringify([{product_id:'phone-a',quantity:1}])])).id;
await transition(legacy,'confirmed');await transition(legacy,'paid');await transition(legacy,'paid');
check((await one("select count(*)::integer as count from public.tenant_financial_entries where order_id=$1 and kind='income'",[legacy])).count===1,'legacy settlement remains idempotent');
await transition(legacy,'cancelled');
check(Number((await one("select sum(case when kind='income' then amount else -amount end) as balance from public.tenant_financial_entries where order_id=$1",[legacy])).balance)===0,'legacy cancellation still reverses the original income');

// New text limits affect only the fields being changed, preserving old data.
await admin("update public.tenant_products set price=101 where id='legacy-long'");checks++;
await assert.rejects(()=>admin("update public.tenant_products set name=$1 where id='phone-a'",['x'.repeat(61)+' · 128 GB']));checks++;
await assert.rejects(()=>admin("update public.tenant_products set warranty=$1 where id='phone-a'",['x'.repeat(81)]));checks++;
await assert.rejects(()=>admin("update public.tenant_products set description=$1 where id='phone-a'",['x'.repeat(1201)]));checks++;
await identity(owner);
const functions=(await one("select has_function_privilege('anon','public.tenant_receive_installment(uuid,uuid,date,text,uuid)','execute') as anonymous,has_function_privilege('authenticated','public.tenant_receive_installment(uuid,uuid,date,text,uuid)','execute') as member"));
check(!functions.anonymous&&functions.member,'new RPCs are explicitly granted only to authenticated users');
await admin(`update public.store_memberships set active=false where store_id='${A}' and user_id='${staff}'`);
await identity(staff);
check((await db.query('select * from public.tenant_order_payments')).rows.length===0,'suspending the seller immediately removes receipt access');
await assert.rejects(()=>create());checks++;
await db.close();
console.log(`Payment database checks passed (${checks} assertions, real Postgres/RLS, no network).`);
