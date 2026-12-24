"use client";
import { useEffect, useRef, useState } from "react";
import { useStore } from "@/components/store/StoreProvider";
import { money } from "@/lib/format";
import AdminIcon from "../AdminIcon";
import AdminSelect from "../AdminSelect";
import AdminPeriodFilter from "../AdminPeriodFilter";
import { reportDay, resolveReportPeriod, type PeriodPreset } from "../report-period";
import { shortDate } from "../order-payments";
import type { AdminProduct, Order, OrderItem } from "../types";
import OperationTicketEditor from "./OperationTicketEditor";
import InvoiceImporter from "../invoices/InvoiceImporter";
import { loadOperationReport } from "./service";
import { operationKindLabels, operationStatusLabels, type OperationKind, type OperationReport, type OperationStatus } from "./types";
import "./operations.css";

type Props = {
  manager: boolean; connected: boolean; products: AdminProduct[]; orders: Order[]; items: OrderItem[];
  revision: unknown; onSaved: () => Promise<void>; onOpen: (id: string) => void;
};
const pageSize = 50;
const ticketDate = (value: string) => { const day = reportDay(value); return day ? shortDate(day) : "Data indisponível"; };

export default function OperationsPanel({ manager, connected, products, orders, items, revision, onSaved, onOpen }: Props) {
  const store = useStore();
  const [period, setPeriod] = useState<PeriodPreset>("month"), [from, setFrom] = useState(""), [to, setTo] = useState("");
  const [kind, setKind] = useState<OperationKind | "all">("all"), [status, setStatus] = useState<OperationStatus | "all">("all"), [search, setSearch] = useState("");
  const [page, setPage] = useState(0), [retry, setRetry] = useState(0), [loading, setLoading] = useState(false), [error, setError] = useState("");
  const [data, setData] = useState<{ key: string; revision: unknown; report: OperationReport } | null>(null);
  const [editor, setEditor] = useState<"purchase" | "return" | "invoice" | null>(null);
  const request = useRef(0), alive = useRef(true), scope = useRef(store.id);
  scope.current = store.id;
  const range = resolveReportPeriod(period, from, to);
  const queryKey = JSON.stringify([store.id, range.from, range.to, range.error ?? "", kind, status, search.trim(), page, retry, connected, manager]);
  const report = connected && !range.error && data?.key === queryKey && data.revision === revision ? data.report : null;
  const availableOrders = orders.filter(row => row.store_id === store.id && (row.status === "confirmed" || row.status === "paid"));
  const ownProducts = products.filter(row => row.store_id === store.id);

  useEffect(() => { alive.current = true; return () => { alive.current = false; request.current++; }; }, []);
  useEffect(() => { setEditor(null); }, [store.id, manager, connected]);
  useEffect(() => {
    const id = ++request.current;
    let active = true;
    setData(null); setError("");
    if (!connected || range.error) { setLoading(false); return; }
    setLoading(true);
    const timer = setTimeout(() => {
      void loadOperationReport(store.id, { from: range.from, to: range.to, kind, status, search: search.trim(), offset: page * pageSize, limit: pageSize }).then(result => {
        if (!active || !alive.current || id !== request.current) return;
        const lastPage = Math.max(0, Math.ceil(result.count / pageSize) - 1);
        if (page > lastPage) { setPage(lastPage); return; }
        setData({ key: queryKey, revision, report: result });
      }).catch(failure => {
        if (active && alive.current && id === request.current) setError(failure instanceof Error ? failure.message : "Não foi possível consultar os protocolos.");
      }).finally(() => { if (active && alive.current && id === request.current) setLoading(false); });
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  }, [store.id, queryKey, revision]);

  function resetPage(action: () => void) { setPage(0); action(); }
  async function created(id: string) {
    const targetStore = store.id;
    await onSaved();
    if (!alive.current || scope.current !== targetStore) return;
    setEditor(null); setRetry(value => value + 1); onOpen(id);
  }
  const waiting = connected && !range.error && !error && (!report || loading);
  const first = report?.count ? page * pageSize + 1 : 0;
  const last = report ? Math.min((page + 1) * pageSize, report.count) : 0;
  return <section className="operation-panel" aria-label="Protocolos das operações">
    <div className="operation-topline"><div><h2>Protocolos da loja</h2><p>Compras, vendas e atendimentos organizados em um histórico.</p></div><div className="operation-primary-actions">
      {manager && <button type="button" disabled={!connected || !ownProducts.length} onClick={() => setEditor("purchase")}><AdminIcon name="products"/>Registrar compra</button>}
      {manager && <button type="button" className="admin-quiet invoice-import-trigger" disabled={!connected} onClick={() => setEditor("invoice")}><AdminIcon name="download"/>Importar XML de compra</button>}
      {availableOrders.length > 0 && <button type="button" className="admin-quiet" disabled={!connected} onClick={() => setEditor("return")}><AdminIcon name="orders"/>Abrir devolução</button>}
    </div></div>
    {manager && connected && !ownProducts.length && <p className="operation-field-note">Cadastre os produtos no catálogo para registrar compras de estoque.</p>}
    <AdminPeriodFilter label="Período dos protocolos" value={period} onChange={value => resetPage(() => setPeriod(value))} from={from} to={to} onFromChange={value => resetPage(() => setFrom(value))} onToChange={value => resetPage(() => setTo(value))} disabled={!connected}/>
    <div className="operation-filters"><label className="operation-search"><span className="admin-sr">Buscar protocolos</span><AdminIcon name="search"/><input value={search} disabled={!connected} onChange={event => resetPage(() => setSearch(event.target.value))} placeholder="Buscar protocolo, cliente ou fornecedor" maxLength={160}/></label>
      <AdminSelect aria-label="Tipo de protocolo" value={kind} disabled={!connected} onChange={event => resetPage(() => setKind(event.target.value as OperationKind | "all"))}><option value="all">Todos os tipos</option>{Object.entries(operationKindLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</AdminSelect>
      <AdminSelect aria-label="Situação do protocolo" value={status} disabled={!connected} onChange={event => resetPage(() => setStatus(event.target.value as OperationStatus | "all"))}><option value="all">Todas as situações</option>{Object.entries(operationStatusLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</AdminSelect>
    </div>
    <div className="operation-summary" role="group" aria-label="Resumo dos protocolos filtrados"><div><span>Protocolos no filtro</span><strong>{report ? report.count : "—"}</strong></div><div><span>Em andamento</span><strong>{report ? report.counts.open : "—"}</strong></div><div><span>Compras de estoque</span><strong>{report ? report.counts.purchase : "—"}</strong></div></div>
    {!connected && <p className="operation-field-note">Conecte o painel da loja para consultar os protocolos.</p>}
    {waiting && <p className="operation-caption" role="status">Consultando protocolos…</p>}
    {error && <div className="operation-report-error" role="alert"><p>{error}</p><button type="button" className="admin-quiet" disabled={loading} onClick={() => setRetry(value => value + 1)}>Tentar novamente</button></div>}
    {report && <><p className="operation-caption">{report.count ? first + "–" + last + " de " + report.count + (report.count === 1 ? " protocolo" : " protocolos") : "Nenhum protocolo neste filtro"}</p>
      {report.tickets.length ? <div className="admin-table-wrap"><table className="operation-table"><thead><tr><th>Protocolo / operação</th><th>Cliente ou fornecedor</th><th>Data / responsável</th><th>Situação</th><th>Valor de referência</th><th><span className="admin-sr">Ações</span></th></tr></thead><tbody>{report.tickets.map(ticket => <tr key={ticket.id}>
        <td><strong className="operation-number">{ticket.number}</strong><span className="operation-row-kind">{operationKindLabels[ticket.kind]}</span>{ticket.title && <small>{ticket.title}</small>}{ticket.legacy && <small className="operation-legacy">Registro anterior</small>}</td>
        <td><span>{ticket.party_name || "Não informado"}</span></td><td><span>{shortDate(ticket.occurred_on)}</span><small>{ticket.actor_name}</small></td>
        <td><span className={"operation-status is-" + ticket.status}>{operationStatusLabels[ticket.status]}</span>{ticket.kind === "purchase" && <div className="operation-purchase-progress"><small className={ticket.received_at ? "is-done" : ""}>{ticket.received_at ? "Estoque recebido em " + ticketDate(ticket.received_at) : "Estoque a receber"}</small><small className={ticket.paid_on ? "is-done" : ""}>{ticket.paid_on ? "Compra paga em " + shortDate(ticket.paid_on) : "Pagamento pendente"}</small></div>}</td>
        <td><strong className="operation-amount">{money(ticket.amount)}</strong></td><td><button type="button" className="admin-quiet operation-open" onClick={() => onOpen(ticket.id)} aria-label={"Abrir protocolo " + ticket.number}>Abrir <span aria-hidden="true">↗</span></button></td>
      </tr>)}</tbody></table></div> : <div className="operation-empty"><AdminIcon name="orders"/><h3>Nenhum protocolo encontrado.</h3><p>Altere o período ou os filtros para consultar outros registros.</p></div>}
      {report.count > pageSize && <div className="operation-pagination" role="group" aria-label="Paginação dos protocolos"><button type="button" className="admin-quiet" disabled={page === 0 || loading} onClick={() => setPage(value => Math.max(0, value - 1))}>Anterior</button><span>Página {page + 1} de {Math.ceil(report.count / pageSize)}</span><button type="button" className="admin-quiet" disabled={last >= report.count || loading} onClick={() => setPage(value => value + 1)}>Próxima</button></div>}
    </>}
    <p className="operation-field-note">Os valores dos protocolos são referências da operação. O Financeiro reúne os recebimentos e pagamentos registrados.{!manager && " Seu acesso mostra apenas os protocolos das suas vendas e atendimentos."}</p>
    {editor === "invoice" && manager && connected && <InvoiceImporter products={products} onClose={() => setEditor(null)} onCatalogSaved={onSaved} onCreated={created}/>}
    {editor && editor !== "invoice" && (editor !== "purchase" || manager) && connected && <OperationTicketEditor kind={editor} products={products} orders={orders} items={items} onClose={() => setEditor(null)} onCreated={created}/>}
  </section>;
}
