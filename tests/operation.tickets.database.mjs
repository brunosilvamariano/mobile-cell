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
const makeOrder=async(quantity=1,store=A,product='phone-a')=>(await one('select public.tenant_create_order_v2($1,$2,$3,$4,$5::jsonb,$6::jsonb) as id',[store,'Cliente local','47900001111','Atendimento local',JSON.stringify([{product_id:product,quantity}]),JSON.stringify({method:'store_credit',pricing:'cash',installment_count:2,down_payment:20000,first_due_date:day,request_id:randomUUID()})])).id;
const tables=['tenant_products','tenant_orders','tenant_order_items','tenant_order_events','tenant_order_installments','tenant_order_payments','tenant_financial_entries','tenant_stock_movements','tenant_store_branding','store_memberships','stores'];
async function snapshot(){const output={};for(const table of tables)output[table]=(await admin(`select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb)as rows from public.${table} t`)).rows[0].rows;return output;}

// Historical sale, reversal and cancellation must generate derived protocols,
// while all original operating rows remain exactly as they were.
await identity(staff);const legacy=await makeOrder();
await db.query('select public.tenant_transition_order($1,$2,$3)',[A,legacy,'confirmed']);
const installment=await one('select id from public.tenant_order_installments where order_id=$1 and number=0',[legacy]);
const payment=(await one('select public.tenant_receive_installment($1,$2,$3::date,$4,$5)as id',[A,installment.id,day,'pix',randomUUID()])).id;
await identity(owner);await db.query('select public.tenant_void_order_payment($1,$2,$3)',[A,payment,'Correção do recebimento local']);
await db.query('select public.tenant_transition_order($1,$2,$3)',[A,legacy,'cancelled']);
await identity(staff);const legacyNoEvent=await makeOrder();await db.query('select public.tenant_transition_order($1,$2,$3)',[A,legacyNoEvent,'confirmed']);
await admin('delete from public.tenant_order_events where order_id=$1',[legacyNoEvent]);
const before=await snapshot();
const itemUniqueBefore=(await one("select oid::text as oid from pg_constraint where conrelid='public.tenant_order_items'::regclass and contype='u'"))?.oid;
const migration=fs.readdirSync('supabase/migrations').find(file=>file.endsWith('_operation_tickets.sql'));
assert.ok(migration);await db.exec(read('supabase/migrations/'+migration));
assert.deepEqual(await snapshot(),before);checks++;
const itemUniquesAfter=(await one("select count(*)::integer as count,min(oid::text)as oid from pg_constraint where conrelid='public.tenant_order_items'::regclass and contype='u'"));
check(itemUniquesAfter.count===1&&(!preexistingUnique||itemUniquesAfter.oid===itemUniqueBefore),'composite unique is created when missing or retained without a redundant index');
check(Number((await one('select count(*)as count from public.tenant_operation_tickets')).count)===4,'backfill sales, cancellation and reversal');
check((await one("select reason from public.tenant_operation_tickets where kind='cancellation'")).reason==='Registro anterior; motivo não informado.','backfill does not invent cancellation reason');
check((await one('select bool_and(legacy)as legacy from public.tenant_operation_tickets')).legacy,'backfill is identified');
const missingDateTicket=await one("select id,reason from public.tenant_operation_tickets where order_id=$1 and kind='sale'",[legacyNoEvent]);
check(missingDateTicket.reason.includes('Data de referência: criação do pedido; data original da operação não disponível'),'missing historical date has explicit source qualifier');
check((await one('select note from public.tenant_operation_ticket_events where ticket_id=$1',[missingDateTicket.id])).note.includes('Data de referência: criação do pedido'),'historical date origin also appears in audit');
const backfillRows=(await one('select jsonb_agg(to_jsonb(t) order by id)as rows from public.tenant_operation_tickets t')).rows;
await db.query("select store_payments_private.capture_operation($1,'sale',$2,null,true)",[A,legacy]);
await db.query("select store_payments_private.capture_operation($1,'cancellation',$2,null,true)",[A,legacy]);
await db.query("select store_payments_private.capture_operation($1,'refund',$2,$3,true)",[A,legacy,payment]);
assert.deepEqual((await one('select jsonb_agg(to_jsonb(t) order by id)as rows from public.tenant_operation_tickets t')).rows,backfillRows);checks++;
const dateDefault=(await one("select pg_get_expr(d.adbin,d.adrelid)as expression from pg_attrdef d join pg_attribute a on a.attrelid=d.adrelid and a.attnum=d.adnum where d.adrelid='public.tenant_financial_entries'::regclass and a.attname='occurred_on'")).expression;
check(dateDefault.includes('America/Sao_Paulo'),'financial date default explicitly uses the store timezone');
for(const zone of ['Pacific/Kiritimati','America/Adak']){
 await db.query("select set_config('TimeZone',$1,false)",[zone]);
 const dated=await one("insert into public.tenant_financial_entries(store_id,kind,amount,description,created_by)values($1,'expense',1,'Data automática local',$2) returning occurred_on::text as day",[A,owner]);
 check(dated.day===day,'financial date default is independent of session timezone '+zone);
}
await db.query("select set_config('TimeZone','UTC',false)");

const purchase=(overrides={})=>({kind:'purchase',request_id:randomUUID(),party_name:'Fornecedor local',contact:'47900001111',title:'Compra de aparelhos',reason:'Reposição de produtos da loja',occurred_on:day,items:[{product_id:'phone-a',quantity:2,unit_amount:60000}],...overrides});
const create=async(payload,store=A)=>(await one('select public.tenant_create_operation_ticket($1,$2::jsonb)as id',[store,JSON.stringify(payload)])).id;
const process=(id,action,note='',date=day,store=A)=>db.query('select public.tenant_process_operation_ticket($1,$2,$3,$4,$5::date)',[store,id,action,note,date]);
const detail=async(id,store=A)=>(await one('select public.tenant_operation_ticket_detail($1,$2)as data',[store,id])).data;
const operationReport=async(filters={},store=A)=>(await one('select public.tenant_operation_report($1,$2::date,$3::date,$4,$5,$6,$7,$8)as data',[store,filters.from??null,filters.to??null,filters.kind??null,filters.status??null,filters.search??'',filters.offset??0,filters.limit??50])).data;
const financeReport=async(filters={},store=A)=>(await one('select public.tenant_finance_report($1,$2::date,$3::date,$4,$5,$6,$7)as data',[store,filters.from??null,filters.to??null,filters.kind??null,filters.search??'',filters.offset??0,filters.limit??50])).data;
await identity(owner);
const payload=purchase(),id=await create(payload),created=await detail(id);
check(/^CMP-\d{6}-000001$/.test(created.ticket.number),'readable per-month purchase protocol');
check(created.ticket.amount===120000&&created.ticket.status==='open','server derives purchase total');
check(created.items[0].name==='Modelo A · 128 GB'&&created.items[0].unit_amount===60000,'purchase snapshots real model and supplied purchase cost');
check(await create(payload)===id,'create retry is stable');
check((await detail(id)).events.length===1,'create retry appends no duplicate event');
await deny(()=>create({...payload,kind:'return'}),'reused request cannot switch type');
const stock=Number((await one("select stock from public.tenant_products where id='phone-a'")).stock);
const initialFinance=await financeReport();
await process(id,'receive_stock');await process(id,'receive_stock');
check(Number((await one("select stock from public.tenant_products where id='phone-a'")).stock)===stock+2,'receive purchase exactly once');
check((await detail(id)).ticket.status==='open','unpaid purchase remains open');
check((await financeReport()).expense===initialFinance.expense,'stock receipt is not payment');
await process(id,'pay_purchase');await process(id,'pay_purchase');
const paid=await detail(id);
check(paid.ticket.status==='resolved'&&paid.ticket.paid_on===day&&paid.ticket.financial_entry_id,'purchase resolves after both actions');
check((await financeReport()).expense===initialFinance.expense+120000,'purchase posts only one expense');
check(paid.events.length===3,'retries do not duplicate processing events');
check((await financeReport()).entries.find(entry=>entry.id===paid.ticket.financial_entry_id)?.ticket_number===paid.ticket.number,'ledger links readable purchase ticket');
check((await financeReport({search:paid.ticket.number})).count===1,'financial protocol search follows exact linked ticket');
check(Number((await one("select cost from public.tenant_products where id='phone-a'")).cost)===60000,'receipt preserves catalog cost policy');
await deny(()=>process(id,'cancel','Compra não realizada'),'processed purchase cannot be cancelled');
await deny(()=>process(id,'close','Concluir manualmente'),'purchase cannot bypass confirmations');

await identity(owner);const stable=await snapshot();await identity(owner);
for(const invalid of [purchase({items:[{product_id:'phone-a',quantity:2,unit_amount:60000},{product_id:'phone-b',quantity:1,unit_amount:1}]}),purchase({items:[{product_id:'phone-a',quantity:0,unit_amount:60000}]}),purchase({items:[{product_id:'phone-a',quantity:1,unit_amount:-1}]}),purchase({store_id:B}),purchase({items:[{product_id:'phone-a',quantity:2,unit_amount:60000},{product_id:'phone-a',quantity:1,unit_amount:60000}]})])await deny(()=>create(invalid),'malformed or cross-store purchase rejected atomically');
assert.deepEqual(await snapshot(),stable);checks++;
await admin("update public.tenant_products set stock=2147483647 where id='phone-a2'");await identity(owner);
const atomicPurchase=await create(purchase({items:[{product_id:'phone-a',quantity:2,unit_amount:60000},{product_id:'phone-a2',quantity:1,unit_amount:70000}]}));
const atomicBefore=await snapshot();await identity(owner);
await deny(()=>process(atomicPurchase,'receive_stock'),'one failing stock update rolls back all prior lines');
assert.deepEqual(await snapshot(),atomicBefore);checks++;
await identity(owner);check((await detail(atomicPurchase)).ticket.received_at===null&&(await detail(atomicPurchase)).events.length===1,'failed receiving leaves protocol and timeline unprocessed');
await admin("update public.tenant_products set stock=10 where id='phone-a2'");
await identity(owner);const cancelledPurchase=await create(purchase());await process(cancelledPurchase,'cancel','Fornecedor cancelou o pedido');await process(cancelledPurchase,'cancel','Outro motivo');
check((await detail(cancelledPurchase)).ticket.status==='cancelled','unprocessed purchase cancellation is idempotent');
await deny(()=>process(cancelledPurchase,'receive_stock'),'cancelled purchase cannot receive stock');

await identity(staff);await deny(()=>create(purchase()),'staff cannot create purchases');
await deny(()=>process(id,'receive_stock'),'staff cannot process purchases');
await deny(()=>detail(id),'staff cannot see purchase details');
check((await operationReport({kind:'purchase'})).count===0,'staff purchase list contains no costs');
check((await one('select count(*)::integer as count from public.tenant_operation_ticket_items where ticket_id=$1',[id])).count===0,'item RLS follows private parent');
await deny(()=>financeReport(),'staff cannot run financial reports');
await identity(foreign);await deny(()=>detail(id),'other store cannot read ticket');await deny(()=>process(id,'pay_purchase'),'other store cannot process ticket');
await deny(()=>create(purchase(),A),'other store cannot issue purchase here');
const foreignId=await create(purchase({items:[{product_id:'phone-b',quantity:1,unit_amount:120000}]}),B);
check((await detail(foreignId,B)).ticket.number===created.ticket.number,'numbering is independent per store');
await identity(outsider);await deny(()=>operationReport(),'nonmember report blocked');
await identity(null);await deny(()=>create(purchase()),'anonymous mutation blocked');await deny(()=>operationReport(),'anonymous report blocked');
await deny(()=>db.query('select * from public.tenant_operation_tickets'),'anonymous table read blocked');

await identity(staff);const order=await makeOrder(2);
await db.query('select public.tenant_transition_order($1,$2,$3)',[A,order,'confirmed']);
const sale=(await operationReport({kind:'sale'})).tickets.find(ticket=>ticket.order_id===order);
check(sale&&!sale.legacy&&sale.status==='resolved','live confirmation issues one sale ticket');
await db.query('select public.tenant_transition_order($1,$2,$3)',[A,order,'confirmed']);
check((await operationReport({search:sale.number})).count===1,'sale retry does not duplicate');
const newEntry=await one('select id from public.tenant_order_installments where order_id=$1 and number=0',[order]);
const newPayment=(await one('select public.tenant_receive_installment($1,$2,$3::date,$4,$5)as id',[A,newEntry.id,day,'pix',randomUUID()])).id;
await identity(owner);const beforeReversal=(await financeReport()).expense;
await db.query('select public.tenant_void_order_payment($1,$2,$3)',[A,newPayment,'Valor recebido por engano na venda']);
await db.query('select public.tenant_void_order_payment($1,$2,$3)',[A,newPayment,'Tentativa de repetir o estorno']);
const liveRefund=(await operationReport({kind:'refund'})).tickets.find(ticket=>ticket.payment_id===newPayment);
check(liveRefund&&!liveRefund.legacy&&liveRefund.amount===20000&&liveRefund.reason==='Valor recebido por engano na venda','live reversal protocol uses actual reversed payment snapshot');
check((await financeReport()).expense===beforeReversal+20000,'protocol capture never duplicates existing reversal ledger');
check((await financeReport()).entries.find(entry=>entry.payment_id===newPayment&&entry.kind==='expense')?.ticket_id===liveRefund.id,'financial reversal uses matching refund ticket');
check((await financeReport({search:liveRefund.number})).expense===20000,'refund protocol search returns the matching cashflow');
check((await one("select occurred_on::text as day from public.tenant_financial_entries where payment_id=$1 and kind='expense'",[newPayment])).day===day,'explicit reversal ledger date matches store civil day');
await identity(staff);
const item=(await admin('select id from public.tenant_order_items where order_id=$1',[order])).rows[0];await identity(staff);
const returnPayload=(quantity=1)=>({kind:'return',order_id:order,request_id:randomUUID(),reason:'Aparelho entregue para revisão',occurred_on:day,party_name:'Nome adulterado',items:[{order_item_id:item.id,quantity,unit_amount:1,name:'Nome adulterado'}]});
const ret=await create(returnPayload());const retDetail=await detail(ret);
check(retDetail.ticket.party_name==='Cliente local'&&retDetail.items[0].unit_amount===100000,'return uses sale snapshots, not client supplied prices or party');
await identity(otherStaff);await deny(()=>detail(ret),'another salesperson cannot read return');await deny(()=>create(returnPayload()),'another salesperson cannot create return on foreign order');
await identity(owner);const returnStock=Number((await one("select stock from public.tenant_products where id='phone-a'")).stock),finBeforeReturn=await financeReport();
await process(ret,'receive_stock');await process(ret,'receive_stock');await process(ret,'close','Aparelho recebido e atendimento concluído');
check(Number((await one("select stock from public.tenant_products where id='phone-a'")).stock)===returnStock+1,'received return affects stock once');
check((await financeReport()).expense===finBeforeReturn.expense,'return ticket never fabricates bank refund');
await identity(staff);const excess=await create(returnPayload(2));await identity(owner);
await deny(()=>process(excess,'receive_stock'),'cumulative returns cannot exceed sold quantity');
await db.query('select public.tenant_cancel_order($1,$2,$3)',[A,order,'Cancelar após devolução']);
await db.query('select public.tenant_cancel_order($1,$2,$3)',[A,order,'Cancelar após devolução novamente']);
check(Number((await one("select stock from public.tenant_products where id='phone-a'")).stock)===returnStock+2,'partial received return plus full cancellation restores only remaining sold units');
check((await one('select status from public.tenant_orders where id=$1',[order])).status==='cancelled','cancellation closes the remaining sale obligation');
await process(excess,'close','Atendimento encerrado sem retorno físico');
check((await detail(excess)).ticket.received_at===null,'close does not imply physical receipt');

await identity(staff);const cancelOrder=await makeOrder();await db.query('select public.tenant_transition_order($1,$2,$3)',[A,cancelOrder,'confirmed']);
const cancelledItem=(await admin('select id from public.tenant_order_items where order_id=$1',[cancelOrder])).rows[0];await identity(staff);
const cancelledReturn=await create({...returnPayload(),order_id:cancelOrder,request_id:randomUUID(),items:[{order_item_id:cancelledItem.id,quantity:1}]});
await deny(()=>db.query('select public.tenant_cancel_order($1,$2,$3)',[A,cancelOrder,'x']),'cancellation requires useful reason');
await db.query('select public.tenant_cancel_order($1,$2,$3)',[A,cancelOrder,'Cliente desistiu antes da retirada']);
await db.query('select public.tenant_cancel_order($1,$2,$3)',[A,cancelOrder,'Tentativa de mudar o histórico']);
const cancellation=(await operationReport({kind:'cancellation'})).tickets.find(ticket=>ticket.order_id===cancelOrder);
check(cancellation.reason==='Cliente desistiu antes da retirada','cancellation stores original reason once');
await identity(owner);await deny(()=>process(cancelledReturn,'receive_stock'),'cancelled order cannot receive extra returned stock');

// Financial refunds and physical returns are separate facts. After every active
// receipt is reversed, cancellation closes the sale and restocks only the units
// that have not already been received through return protocols.
await identity(owner);const stockBeforeFull=Number((await one("select stock from public.tenant_products where id='phone-a'")).stock);
await identity(staff);const fullOrder=await makeOrder();await db.query('select public.tenant_transition_order($1,$2,$3)',[A,fullOrder,'confirmed']);
const fullSchedule=(await db.query('select id from public.tenant_order_installments where order_id=$1 order by number',[fullOrder])).rows;
for(const row of fullSchedule)await db.query('select public.tenant_receive_installment($1,$2,$3::date,$4,$5)',[A,row.id,day,'pix',randomUUID()]);
check((await one('select status from public.tenant_orders where id=$1',[fullOrder])).status==='paid','full payment settles the original sale');
const fullItem=(await admin('select id from public.tenant_order_items where order_id=$1',[fullOrder])).rows[0];await identity(staff);
const fullReturn=await create({kind:'return',order_id:fullOrder,request_id:randomUUID(),reason:'Cliente devolveu o aparelho integralmente',occurred_on:day,items:[{order_item_id:fullItem.id,quantity:1}]});
await identity(owner);await process(fullReturn,'receive_stock');
check(Number((await one("select stock from public.tenant_products where id='phone-a'")).stock)===stockBeforeFull,'full physical return restores original stock before financial reversal');
await assert.rejects(()=>db.query('select public.tenant_cancel_order($1,$2,$3)',[A,fullOrder,'Cancelar a venda devolvida']),/Estorne os recebimentos/);checks++;
const fullReceipts=(await db.query('select id from public.tenant_order_payments where order_id=$1 and voided_at is null',[fullOrder])).rows;
for(const row of fullReceipts)await db.query('select public.tenant_void_order_payment($1,$2,$3)',[A,row.id,'Reembolso integral após devolução do aparelho']);
await db.query('select public.tenant_cancel_order($1,$2,$3)',[A,fullOrder,'Venda reembolsada e aparelho devolvido']);
await db.query('select public.tenant_cancel_order($1,$2,$3)',[A,fullOrder,'Repetição segura do cancelamento']);
const fullState=await one("select o.status,case when o.status='cancelled' then 0 else greatest(o.total-coalesce((select sum(p.amount)from public.tenant_order_payments p where p.store_id=o.store_id and p.order_id=o.id and p.voided_at is null),0),0)end as balance from public.tenant_orders o where o.id=$1",[fullOrder]);
check(fullState.status==='cancelled'&&Number(fullState.balance)===0,'paid-return-refund-cancel closes the receivable obligation');
check(Number((await one("select stock from public.tenant_products where id='phone-a'")).stock)===stockBeforeFull,'full cancellation does not restock returned units again');
check(Number((await one("select coalesce(sum(case when kind='income' then amount else -amount end),0)as net from public.tenant_financial_entries where order_id=$1",[fullOrder])).net)===0,'full refund leaves zero net cashflow for the sale');
check(Number((await one('select coalesce(sum(quantity),0)as net from public.tenant_stock_movements where order_id=$1',[fullOrder])).net)===0,'full return and cancellation leave zero net stock movement');
check((await one("select count(*)::integer as count from public.tenant_operation_tickets where order_id=$1 and kind='cancellation'",[fullOrder])).count===1,'full refund cancellation retries retain one protocol');
const report=await operationReport({limit:1}),all=await operationReport({limit:100});
check(report.count===all.count&&report.count>report.tickets.length,'operation aggregates cover beyond first page');
check(report.counts.sale===all.counts.sale&&report.counts.purchase===all.counts.purchase,'counts independent from pagination');
const fullFinance=await financeReport({limit:100}),financePage=await financeReport({limit:1});
check(fullFinance.income===financePage.income&&fullFinance.expense===financePage.expense&&fullFinance.count===financePage.count,'finance aggregates cover all filtered rows');
check((await operationReport({from:'2000-01-01',to:'2000-01-31'})).count===0,'calendar date filter respects boundary');
await deny(()=>operationReport({from:'2026-02-02',to:'2026-02-01'}),'invalid operation date range');await deny(()=>financeReport({limit:101}),'unbounded report page rejected');
await deny(()=>db.query("update public.tenant_operation_tickets set amount=1 where id=$1",[id]),'direct ticket mutation forbidden');
await deny(()=>db.query('delete from public.tenant_operation_ticket_events where ticket_id=$1',[id]),'audit deletion forbidden');
for(const fn of ['operation_number(uuid,text,date)','capture_operation(uuid,text,uuid,uuid,boolean,timestamptz,uuid,text)','capture_order_operation()','capture_payment_reversal()']) {
 const privilege=await one('select has_function_privilege($1,$2,$3)as allowed',['authenticated','store_payments_private.'+fn,'execute']);check(!privilege.allowed,'internal issuer is not an authenticated API: '+fn);
}
const outerPermission=await one("select prosecdef as definer from pg_proc where oid='public.tenant_process_operation_ticket(uuid,uuid,text,text,date)'::regprocedure");check(!outerPermission.definer,'public mutation wrapper remains security invoker');
await identity(staff);check((await operationReport()).tickets.every(ticket=>ticket.kind!=='purchase'),'staff reports expose no purchase snapshots');
await admin('update public.store_memberships set active=false where store_id=$1 and user_id=$2',[A,owner]);await identity(owner);await deny(()=>process(ret,'close','Outra conclusão'),'revoked membership is enforced on retries');
await admin('update public.store_memberships set active=true where store_id=$1 and user_id=$2',[A,owner]);
await db.close();console.log(`Operation ticket database checks passed (${checks} assertions; real PostgreSQL/RLS, atomic stock and cashflow, idempotency, source tickets, scoped reports and preserved history; no network).`);
