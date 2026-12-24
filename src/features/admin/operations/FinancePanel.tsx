"use client";
import { useEffect, useRef, useState } from "react";
import { useStore } from "@/components/store/StoreProvider";
import { money } from "@/lib/format";
import AdminSelect from "../AdminSelect";
import AdminPeriodFilter from "../AdminPeriodFilter";
import { resolveReportPeriod, type PeriodPreset } from "../report-period";
import { shortDate } from "../order-payments";
import { loadFinanceReport } from "./service";
import type { FinanceEntryRow, FinanceReport } from "./types";
import "./operations.css";

function entryCategory(entry: FinanceEntryRow) {
  return entry.ticket_number?.startsWith("CMP-") ? "Compra de estoque" : entry.order_id ? entry.kind === "income" ? "Vendas" : "Estorno / reembolso" : entry.kind === "income" ? "Outras entradas" : "Compras e despesas";
}
function entryDescription(entry: FinanceEntryRow) {
  if (entry.ticket_number?.startsWith("CMP-")) return "Pagamento de compra de estoque";
  if (entry.payment_id && entry.order_id) return entry.kind === "income" ? "Recebimento de venda" : "Estorno de recebimento";
  return entry.description;
}
export default function FinancePanel({ revision, connected, onOpenTicket }: { revision: unknown; connected: boolean; onOpenTicket: (id: string) => void }) {
  const store = useStore();
  const [period, setPeriod] = useState<PeriodPreset>("month"), [from, setFrom] = useState(""), [to, setTo] = useState("");
  const [kind, setKind] = useState("all"), [search, setSearch] = useState(""), [page, setPage] = useState(0), [retry, setRetry] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; revision: unknown; report: FinanceReport } | null>(null);
  const [failure, setFailure] = useState<{ key: string; revision: unknown; message: string } | null>(null), [loading, setLoading] = useState(true);
  const request = useRef(0), range = resolveReportPeriod(period, from, to);
  const query = JSON.stringify({ from: range.from, to: range.to, kind, search, offset: page * 50, limit: 50 });
  const key = JSON.stringify([store.id, query, range.error ?? "", connected, retry]);
  const context = useRef({ key, revision });
  context.current = { key, revision };
  const data = connected && !range.error && loaded?.key === key && Object.is(loaded.revision, revision) ? loaded.report : null;
  const error = range.error || (failure?.key === key && Object.is(failure.revision, revision) ? failure.message : "");
  useEffect(() => {
    const current = ++request.current; let active = true;
    const matches = () => active && current === request.current && context.current.key === key && Object.is(context.current.revision, revision);
    setLoaded(null); setFailure(null); setLoading(connected && !range.error);
    if (!connected || range.error) return;
    const timer = setTimeout(() => { void loadFinanceReport(store.id, JSON.parse(query)).then(result => { if (matches()) { setLoaded({ key, revision, report: result }); setLoading(false); } }).catch(reason => { if (matches()) { setFailure({ key, revision, message: reason instanceof Error ? reason.message : "Não foi possível consultar o financeiro." }); setLoading(false); } }); }, 200);
    return () => { active = false; clearTimeout(timer); };
  }, [store.id, query, key, range.error, connected, revision]);
  const waiting = connected && !range.error && !error && (loading || !data);
  return <section className="operation-finance" aria-label="Financeiro por período">
    <AdminPeriodFilter value={period} onChange={value => { setPeriod(value); setPage(0); }} from={from} to={to} onFromChange={value => { setFrom(value); setPage(0); }} onToChange={value => { setTo(value); setPage(0); }} label="Período financeiro"/>
    <div className="operation-filters"><label><span className="admin-sr">Buscar lançamentos</span><input value={search} maxLength={160} placeholder="Buscar descrição ou protocolo" onChange={event => { setSearch(event.target.value); setPage(0); }}/></label><AdminSelect aria-label="Tipo de lançamento" value={kind} onChange={event => { setKind(event.target.value); setPage(0); }}><option value="all">Entradas e saídas</option><option value="income">Somente entradas</option><option value="expense">Somente saídas</option></AdminSelect></div>
    <div className="operation-summary finance-period-summary" aria-label="Totais do filtro financeiro"><div><span>Entradas no período</span><strong>{data ? money(data.income) : "—"}</strong></div><div><span>Saídas no período</span><strong>{data ? money(data.expense) : "—"}</strong></div><div><span>Saldo dos lançamentos</span><strong>{data ? money(data.income - data.expense) : "—"}</strong><small>Entradas menos saídas deste filtro</small></div></div>
    {waiting && <p role="status" className="operation-field-note">Consultando lançamentos…</p>}{error && <div className="operation-report-error" role="alert"><p>{error}</p>{!range.error && <button type="button" onClick={() => setRetry(value => value + 1)}>Tentar novamente</button>}</div>}
    {data && <><div className="operation-topline"><h2>Histórico financeiro</h2><span className="operation-caption">{range.label} · {data.count} lançamentos</span></div><div className="admin-table-wrap"><table className="operation-table"><thead><tr><th>Descrição / protocolo</th><th>Data</th><th>Tipo</th><th>Categoria</th><th>Valor</th><th><span className="admin-sr">Ações</span></th></tr></thead><tbody>{data.entries.map(entry => <tr key={entry.id}><td><strong>{entryDescription(entry)}</strong>{entry.ticket_number && <small>{entry.ticket_number}</small>}</td><td>{shortDate(entry.occurred_on)}</td><td><span className={"operation-status is-" + (entry.kind === "income" ? "resolved" : "outgoing")}>{entry.kind === "income" ? "Entrada" : "Saída"}</span></td><td>{entryCategory(entry)}</td><td><strong>{money(entry.amount)}</strong></td><td>{entry.ticket_id && <button className="admin-quiet operation-open" onClick={() => onOpenTicket(entry.ticket_id!)}>Ver protocolo ↗</button>}</td></tr>)}</tbody></table></div>{!data.entries.length && <div className="admin-empty"><h3>Nenhum lançamento neste filtro.</h3><p>Os pagamentos das vendas e das compras confirmados aparecem aqui. Ajuste o período para consultar outros registros.</p></div>}<div className="operation-pagination"><button type="button" className="admin-quiet" disabled={!page || loading} onClick={() => setPage(value => value - 1)}>← Anterior</button><span>{data.count ? `${page * 50 + 1}–${Math.min((page + 1) * 50, data.count)} de ${data.count}` : "0 lançamentos"}</span><button type="button" className="admin-quiet" disabled={(page + 1) * 50 >= data.count || loading} onClick={() => setPage(value => value + 1)}>Próxima →</button></div></>}
    <p className="operation-field-note">Os totais consideram todos os lançamentos do filtro, inclusive os de outras páginas. A data é a do recebimento ou pagamento registrado; uma venda em aberto não entra como dinheiro recebido.</p>
  </section>;
}
