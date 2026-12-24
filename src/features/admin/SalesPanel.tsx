"use client";
import { useState } from "react";
import { useStore } from "@/components/store/StoreProvider";
import { money, normalize } from "@/lib/format";
import AdminIcon from "./AdminIcon";
import AdminSelect from "./AdminSelect";
import AdminPeriodFilter from "./AdminPeriodFilter";
import { dayInReportPeriod, reportDay, resolveReportPeriod, type PeriodPreset, type ReportPeriod } from "./report-period";
import { activePayment, paymentMethodLabels, receivedTotal, shortDate, todayLocal } from "./order-payments";
import type { Order, OrderInstallment, OrderItem, OrderPayment } from "./types";
import "./sales.css";

type SalesData = { orders: Order[]; items: OrderItem[]; installments: OrderInstallment[]; payments: OrderPayment[] };
type Props = SalesData & { manager: boolean; onOpen: (order: Order) => void };
type SaleRow = {
  order: Order;
  items: { name: string; quantity: number }[];
  received: number;
  balance: number;
  settled: boolean;
  paidInstallments: number;
  installmentCount: number;
  entryAmount: number;
  entryPaid: boolean;
  nextDue: string | null;
};
type SalesFilters = { search: string; status: string; method: string; seller: string; period?: ReportPeriod };

// Totals use actual active receipts. An unconfirmed or cancelled order never becomes
// a sale here, and reversing a receipt restores the corresponding balance.
export function summarizeSales({ orders, items, installments, payments }: SalesData, storeId: string): SaleRow[] {
  return orders.filter(order => order.store_id === storeId && (order.status === "confirmed" || order.status === "paid")).map(order => {
    const ownPayments = payments.filter(payment => payment.store_id === storeId && payment.order_id === order.id);
    const schedule = installments.filter(row => row.store_id === storeId && row.order_id === order.id);
    const received = order.payment_method ? receivedTotal(ownPayments, order.id) : order.status === "paid" ? order.total : 0;
    const balance = Math.max(0, order.total - received);
    const numbered = schedule.filter(row => row.number > 0);
    const entry = schedule.find(row => row.number === 0);
    const next = schedule.filter(row => !activePayment(ownPayments, row.id)).sort((a, b) => a.due_date.localeCompare(b.due_date))[0];
    return {
      order,
      items: items.filter(item => item.store_id === storeId && item.order_id === order.id).map(item => ({ name: item.name, quantity: item.quantity })),
      received, balance, settled: balance === 0,
      paidInstallments: numbered.filter(row => activePayment(ownPayments, row.id)).length,
      installmentCount: order.installment_count ?? numbered.length,
      entryAmount: order.down_payment ?? entry?.amount ?? 0,
      entryPaid: Boolean(entry && activePayment(ownPayments, entry.id)),
      nextDue: balance > 0 ? next?.due_date ?? null : null,
    };
  });
}

export function filterSales(rows: SaleRow[], filters: SalesFilters): SaleRow[] {
  const search = normalize(filters.search.trim());
  return rows.filter(row => (!search || normalize([row.order.customer, row.order.contact, row.order.id, ...row.items.map(item => item.name)].join(" ")).includes(search))
    && (filters.status === "all" || (filters.status === "paid" ? row.settled : !row.settled))
    && (filters.method === "all" || row.order.payment_method === filters.method)
    && (filters.seller === "all" || (row.order.created_by || "legacy") === filters.seller)
    && (!filters.period || dayInReportPeriod(reportDay(row.order.created_at) || "", filters.period)));
}

function saleDate(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "Data indisponível";
}

export default function SalesPanel({ orders, items, installments, payments, manager, onOpen }: Props) {
  const store = useStore();
  const [search, setSearch] = useState(""), [status, setStatus] = useState("all"), [method, setMethod] = useState("all"), [seller, setSeller] = useState("all");
  const [period, setPeriod] = useState<PeriodPreset>("all"), [from, setFrom] = useState(""), [to, setTo] = useState("");
  const range = resolveReportPeriod(period, from, to);
  const allSales = summarizeSales({ orders, items, installments, payments }, store.id);
  const sales = filterSales(allSales, { search: "", status: "all", method: "all", seller: "all", period: range });
  const rows = filterSales(sales, { search, status, method, seller });
  const totals = rows.reduce((sum, row) => ({ sold: sum.sold + row.order.total, received: sum.received + row.received, balance: sum.balance + row.balance }), { sold: 0, received: 0, balance: 0 });
  const sellers = [...new Map(allSales.map(row => [row.order.created_by || "legacy", row.order.seller_name || "Registro anterior"])).entries()];
  const paidCount = sales.filter(row => row.settled).length;
  return <section className="admin-panel sales-panel" aria-label="Vendas confirmadas e recebimentos">
    <AdminPeriodFilter label="Período das vendas" value={period} onChange={setPeriod} from={from} to={to} onFromChange={setFrom} onToChange={setTo}/>
    <div className="sales-view-tabs" role="group" aria-label="Situação das vendas">
      {[{ id: "all", label: "Todas as vendas", count: sales.length }, { id: "open", label: "Em recebimento", count: sales.length - paidCount }, { id: "paid", label: "Pagas", count: paidCount }].map(tab => <button type="button" key={tab.id} aria-pressed={status === tab.id} onClick={() => setStatus(tab.id)}><span>{tab.label}</span><small>{tab.count}</small></button>)}
    </div>
    <div className="sales-controls">
      <label className="sales-search"><span className="admin-sr">Buscar vendas</span><AdminIcon name="search"/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Buscar cliente, produto ou pedido"/></label>
      <AdminSelect aria-label="Forma de pagamento das vendas" value={method} onChange={event => setMethod(event.target.value)}><option value="all">Todas as formas</option>{Object.entries(paymentMethodLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</AdminSelect>
      {manager && <AdminSelect aria-label="Vendedor responsável" value={seller} onChange={event => setSeller(event.target.value)}><option value="all">Todos os vendedores</option>{sellers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</AdminSelect>}
    </div>
    <div className="sales-metrics" role="group" aria-label="Resumo das vendas filtradas"><div><span>Total vendido</span><strong>{range.error ? "—" : money(totals.sold)}</strong></div><div><span>Recebido destas vendas</span><strong>{range.error ? "—" : money(totals.received)}</strong></div><div><span>Saldo destas vendas</span><strong>{range.error ? "—" : money(totals.balance)}</strong></div></div>
    <p className="sales-list-caption">{range.error ? "Confira as datas para consultar as vendas." : rows.length + (rows.length === 1 ? " venda neste filtro" : " vendas neste filtro")}</p>
    {rows.length ? <div className="admin-table-wrap"><table className="sales-table"><thead><tr><th>Cliente / venda</th><th>Produtos</th><th>Pagamento</th><th>Total / recebido</th><th>Saldo a receber</th><th><span className="admin-sr">Ações</span></th></tr></thead><tbody>{rows.map(row => {
      const order = row.order, firstItem = row.items[0], itemCount = row.items.reduce((sum, item) => sum + item.quantity, 0);
      const paymentLabel = order.payment_method ? paymentMethodLabels[order.payment_method] : "Registro anterior";
      return <tr key={order.id}>
        <td><strong>{order.customer}</strong><small className="admin-code">#{order.id.slice(0, 8)} · {saleDate(order.created_at)}</small>{manager && <small className="admin-code">{order.seller_name || "Registro anterior"}</small>}</td>
        <td><span className="sales-product-name">{firstItem?.name || "Itens no pedido"}</span><small className="admin-code">{itemCount} {itemCount === 1 ? "unidade" : "unidades"}{row.items.length > 1 ? " · +" + (row.items.length - 1) + " " + (row.items.length === 2 ? "produto" : "produtos") : ""}</small></td>
        <td><span className="sales-payment-method">{paymentLabel}{order.payment_method === "credit" ? " · " + (order.installment_count || 1) + "×" : ""}</span><span className={"sales-payment-state" + (row.settled ? " is-paid" : "")}>{row.settled ? "Pago" : order.payment_method === "store_credit" ? "Parcelado" : "Em recebimento"}</span>{order.payment_method === "store_credit" && <small className="admin-code">{row.paidInstallments}/{row.installmentCount} {row.installmentCount === 1 ? "parcela paga" : "parcelas pagas"}</small>}{row.entryAmount > 0 && <small className="sales-entry">Entrada {money(row.entryAmount)} · {row.entryPaid ? "recebida" : "a receber"}</small>}</td>
        <td><strong>{money(order.total)}</strong><small className="admin-code">Recebido {money(row.received)}</small></td>
        <td><strong>{money(row.balance)}</strong>{row.nextDue && <small className={"admin-code" + (row.nextDue < todayLocal() ? " sales-overdue" : "")}>{order.payment_method === "store_credit" ? row.nextDue < todayLocal() ? "Vencido em " : "Próximo: " : "Previsto: "}{shortDate(row.nextDue)}</small>}</td>
        <td><button type="button" className="admin-quiet sales-open" onClick={() => onOpen(order)}>Abrir venda <span aria-hidden="true">↗</span></button></td>
      </tr>;
    })}</tbody></table></div> : !range.error && <div className="admin-empty sales-empty"><AdminIcon name="orders"/><h3>{sales.length ? "Nenhuma venda com esses filtros." : allSales.length ? "Nenhuma venda neste período." : "As vendas confirmadas ficam aqui."}</h3><p>{allSales.length ? "Ajuste o período, a busca ou a forma de pagamento para encontrar a venda." : "Crie o pedido e confirme a venda. Depois, acompanhe os pagamentos e os recibos por aqui."}</p>{allSales.length > 0 && <button type="button" className="admin-quiet" onClick={() => { setSearch(""); setStatus("all"); setMethod("all"); setSeller("all"); setPeriod("all"); setFrom(""); setTo(""); }}>Limpar filtros</button>}</div>}
    <p className="sales-panel-note">O período considera a data de criação da venda, no horário de São Paulo. Recebido e saldo mostram a situação atual dessas vendas, inclusive baixas de outras datas. Consulte o Financeiro para os valores recebidos em cada período.{!manager && " Seu acesso mostra apenas as suas vendas."}</p>
  </section>;
}
