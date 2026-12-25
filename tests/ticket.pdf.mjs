import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { PDFDocument, PDFArray, PDFName, decodePDFRawStream } from 'pdf-lib';

const require = createRequire(import.meta.url), cache = new Map();
function load(filename) {
  if (cache.has(filename)) return cache.get(filename).exports;
  const module = { exports: {} }; cache.set(filename, module);
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { fileName: filename, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const scopedRequire = name => name.startsWith('.') ? load(path.resolve(path.dirname(filename), name + '.ts')) : require(name);
  new Function('require', 'module', 'exports', code)(scopedRequire, module, module.exports);
  return module.exports;
}
const { buildTicketPdf, ticketPdfFilename } = load(path.resolve('src/features/admin/operations/ticket-pdf.ts'));
const presentation = load(path.resolve('src/features/admin/operations/ticket-presentation.ts'));
const STORE = '00000000-0000-4000-8000-000000000001', ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const store = { id: STORE, name: 'Loja de teste Própria', phone: '(47) 90000-1111', email: 'loja@example.test', address: 'Rua de teste, 123', city: 'Joinville / SC' };
function sample() {
  return {
    ticket: { id: ID, store_id: STORE, number: 'CMP-202612-000001', kind: 'purchase', status: 'open', order_id: null, payment_id: null, party_name: 'Fornecedor de teste', contact: '(47) 90000-1111', title: 'Reposição de aparelhos', reason: 'Conferir os aparelhos e os acessórios no recebimento.', amount: 150000, occurred_on: '2026-12-23', created_by: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', actor_name: 'Gestora Cássia', created_at: '2026-12-23T16:20:00Z', received_at: null, received_by: null, paid_on: null, financial_entry_id: null, legacy: false, request_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', resolution: '' },
    items: [{ id: 'item-1', store_id: STORE, ticket_id: ID, product_id: 'test-phone', order_item_id: null, name: 'iPhone 13 · 128 GB · Azul', quantity: 2, unit_amount: 75000 }],
    events: [{ id: 'event-1', store_id: STORE, ticket_id: ID, actor_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', actor_name: 'Gestora Cássia', action: 'created', note: 'Compra registrada, aguardando aparelhos e pagamento.', created_at: '2026-12-23T16:20:00Z' }],
  };
}
async function pdfText(bytes) {
  const document = await PDFDocument.load(bytes), pages = [];
  for (const page of document.getPages()) {
    const contents = page.node.Contents(), streams = contents instanceof PDFArray ? contents.asArray() : [contents], lines = [];
    for (const reference of streams) {
      const stream = document.context.lookup(reference), operators = Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1');
      for (const match of operators.matchAll(/<([a-f\d]+)>\s*Tj/gi)) lines.push(new TextDecoder('windows-1252').decode(Buffer.from(match[1], 'hex')));
    }
    pages.push(lines.join('\n'));
  }
  return { document, pages, text: pages.join('\n').replaceAll('\u00a0', ' ') };
}
let scenarios = 0;
async function test(name, run) { try { await run(); scenarios++; } catch (error) { error.message = name + ': ' + error.message; throw error; } }

await test('the real PDF identifies the operation without fabricating payment', async () => {
  const input = sample(); input.ticket.secret_key = 'must-not-be-published'; input.items[0].private_customer_notes = 'private-unrelated-data';
  const bytes = await buildTicketPdf(input, { ...store, supabase_key: 'secret-unrelated-store-key' }), result = await pdfText(bytes);
  assert.equal(Buffer.from(bytes).subarray(0, 5).toString(), '%PDF-');
  assert.equal(result.document.getTitle(), 'Protocolo CMP-202612-000001'); assert.equal(result.document.getAuthor(), store.name);
  assert.ok(result.pages.length <= 2, 'an ordinary internal ticket fits within two A4 pages');
  for (const expected of ['Protocolo de atendimento', 'CMP-202612-000001', 'Compra de estoque', 'Em andamento', 'Gestora Cássia', 'Fornecedor de teste', 'iPhone 13', '128 GB', 'R$ 750,00', 'R$ 1.500,00', '23/12/2026', 'Não registrado', 'Assinatura da loja', 'Controle interno da loja']) assert.ok(result.text.includes(expected), expected);
  assert.doesNotMatch(result.text, /must-not-be-published|private-unrelated-data|secret-unrelated-store-key|Recibo de pagamento|pagamento confirmado pelo banco/);
  assert.equal(result.document.catalog.get(PDFName.of('OpenAction')), undefined);
  if (process.argv.includes('--artifact')) { fs.mkdirSync('artifacts', { recursive: true }); fs.writeFileSync('artifacts/ticket-preview.pdf', bytes); }
});
await test('the PDF preserves a recorded purchase and event sequence', async () => {
  const detail = sample();
  detail.ticket.status = 'resolved'; detail.ticket.received_at = '2026-12-23T17:00:00Z'; detail.ticket.paid_on = '2026-12-24';
  detail.events.unshift({ ...detail.events[0], id: 'event-2', action: 'pay_purchase', note: 'Pagamento da compra já realizado foi registrado no financeiro.', created_at: '2026-12-24T16:00:00Z' });
  const result = await pdfText(await buildTicketPdf(detail, store));
  assert.match(result.text, /Concluído/); assert.match(result.text, /Registrado em 24\/12\/2026/);
  assert.ok(result.text.indexOf('Protocolo aberto') < result.text.indexOf('Pagamento da compra registrado'), 'history is sorted by timestamp');
});
await test('refunds use reference amounts and do not require the contextual item total to match', async () => {
  const detail = sample();
  Object.assign(detail.ticket, { kind: 'refund', number: 'REE-202612-000004', status: 'resolved', amount: 50000, order_id: ID, title: 'Estorno de recebimento', legacy: true });
  const result = await pdfText(await buildTicketPdf(detail, store));
  assert.match(result.text, /VALOR DE REFERÊNCIA/); assert.match(result.text, /R\$ 500,00/); assert.match(result.text, /R\$ 1.500,00/);
  assert.match(result.text, /registro anterior/); assert.match(result.text, /Estorno \/ reembolso/);
  assert.doesNotMatch(result.text, /VALOR RECEBIDO NESTE COMPROVANTE|Pagamento da compra/);
});
await test('scope mismatches and malformed operational values cannot produce a document', async () => {
  const mutators = [d => d.ticket.store_id = 'another-store', d => d.items[0].ticket_id = 'another-ticket', d => d.events[0].store_id = 'another-store', d => d.ticket.amount = -1, d => d.items[0].quantity = 0, d => d.items[0].unit_amount = 1.5, d => d.ticket.occurred_on = '2026-02-30', d => d.ticket.number = '../untrusted', d => d.events[0].created_at = 'bad-date', d => d.ticket.paid_on = 'bad-date'];
  for (const mutate of mutators) { const detail = sample(); mutate(detail); await assert.rejects(buildTicketPdf(detail, store)); }
  assert.throws(() => presentation.assertTicketScope(sample(), STORE, 'different-ticket'));
});
await test('long item lists, long notes and Unicode paginate without loss or crashes', async () => {
  const detail = sample();
  detail.ticket.reason = 'Descrição do atendimento com observações detalhadas. '.repeat(70);
  detail.items = Array.from({ length: 100 }, (_, index) => ({ ...detail.items[0], id: 'item-' + index, name: ('APARELHO-' + String(index).padStart(3, '0') + ' · ' + 'Acabamento e acessórios do aparelho. '.repeat(6)).slice(0, 250), quantity: 1, unit_amount: 1500 }));
  detail.events[0].note = 'Observação com emoji 😊 e símbolos ✓ 💳, preservando o conteúdo disponível na fonte.';
  const result = await pdfText(await buildTicketPdf(detail, store));
  assert.ok(result.pages.length > 3);
  for (let index = 0; index < 100; index++) assert.ok(result.text.includes('APARELHO-' + String(index).padStart(3, '0')), 'item ' + index);
  assert.match(result.pages.at(-1), /Assinatura da loja/);
  result.pages.forEach((text, index) => { assert.ok(text.includes(detail.ticket.number)); assert.ok(text.includes((index + 1) + ' / ' + result.pages.length)); });
  assert.match(result.text, /Observação com emoji/);
});
await test('ticket actions distinguish stock, paid purchases and read-only records', () => {
  const { ticket, items } = sample();
  assert.deepEqual(presentation.availableTicketActions(ticket, items, false), []);
  assert.deepEqual(presentation.availableTicketActions(ticket, items, true), ['receive_stock', 'pay_purchase', 'cancel']);
  assert.deepEqual(presentation.availableTicketActions({ ...ticket, received_at: '2026-12-24T12:00:00Z' }, items, true), ['pay_purchase']);
  assert.deepEqual(presentation.availableTicketActions({ ...ticket, paid_on: '2026-12-24' }, items, true), ['receive_stock']);
  assert.deepEqual(presentation.availableTicketActions({ ...ticket, kind: 'return' }, items, true), ['receive_stock', 'close', 'cancel']);
  assert.deepEqual(presentation.availableTicketActions({ ...ticket, kind: 'return', received_at: '2026-12-24T12:00:00Z' }, items, true), ['close']);
  for (const kind of ['sale', 'cancellation', 'refund']) assert.deepEqual(presentation.availableTicketActions({ ...ticket, kind }, items, true), []);
  for (const status of ['resolved', 'cancelled']) assert.deepEqual(presentation.availableTicketActions({ ...ticket, status }, items, true), []);
});
await test('dates use São Paulo and filenames cannot contain a path', () => {
  assert.equal(presentation.ticketDate('2026-12-24T01:00:00Z'), '23/12/2026');
  assert.equal(presentation.ticketDate('2026-12-24'), '24/12/2026');
  assert.equal(presentation.ticketDate('2026-02-30'), 'Data indisponível');
  assert.equal(ticketPdfFilename(sample().ticket), 'protocolo-CMP-202612-000001.pdf');
  assert.doesNotMatch(ticketPdfFilename({ number: '../bad\\path?name' }), /\.\.|[\\/?]/);
});
await test('correction PDF shows new links and preserves long before/after history',async()=>{
  const detail=sample();detail.ticket.status='resolved';detail.ticket.received_at='2026-12-24T12:00:00Z';detail.ticket.paid_on='2026-12-24';
  detail.events.push({...detail.events[0],id:'correction',action:'correct_products',note:'Vínculo corrigido.\n'+Array.from({length:60},(_,i)=>`LINHA-${i} · iPhone 13 Pro Max 256 GB -> iPhone 13 256 GB; unidades transferidas.`).join('\n')+'\nPagamento original preservado.'});
  const result=await pdfText(await buildTicketPdf(detail,store));assert.match(result.text,/Produtos corrigidos e estoque transferido/);assert.match(result.text,/LINHA-59/);assert.match(result.text,/Pagamento original preservado/);assert.ok(result.pages.length>2);
});
console.log(`Operation ticket PDF checks passed (${scenarios} scenarios; real multi-page PDFs, scoped data, reference amounts, dates and explicit action availability; no network).`);
