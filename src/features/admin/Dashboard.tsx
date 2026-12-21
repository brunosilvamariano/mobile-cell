"use client";
import { useState } from "react";
import AdminSelect from "./AdminSelect";
import AdminIcon from "./AdminIcon";
import { money } from "@/lib/format";
import type { AdminProduct, Order, OrderItem, Entry, Member } from "./types";

type Props = { products: AdminProduct[]; orders: Order[]; items: OrderItem[]; entries: Entry[]; member: Member | null; onOrders: () => void; onProducts: (focus?: string) => void; onNewOrder: () => void; onFinance: () => void; onOrder: (order: Order) => void };
type Day = { label: string; value: number };
function MovementChart({ data, manager }: { data: Day[]; manager: boolean }) {
  const hasData = data.some(day => day.value > 0);
  const maximum = Math.max(1, ...data.map(day => day.value));
  const top = hasData ? Math.ceil(maximum / (manager ? 10000 : 5)) * (manager ? 10000 : 5) : 1;
  const points = data.map((day, index) => ({ x: 68 + index * 714 / Math.max(1, data.length - 1), y: 222 - day.value / top * 190 }));
  const line = points.map((point, index) => (index ? "L" : "M") + point.x + "," + point.y).join(" ");
  const ticks = [0, 1, 2, 3, 4];
  const dates = [...new Set([0, Math.floor((data.length - 1) / 3), Math.floor((data.length - 1) * 2 / 3), data.length - 1])];
  return <div className="reference-chart">
    <svg viewBox="0 0 820 265" role="img" aria-label={manager ? "Recebimentos por dia no período selecionado" : "Meus pedidos por dia no período selecionado"}>
      <title>{hasData ? (manager ? "Recebimentos registrados" : "Pedidos registrados") : "Sem movimentações no período"}</title>
      {ticks.map(tick => <g key={tick}><line x1="68" x2="782" y1={222 - tick * 47.5} y2={222 - tick * 47.5} className="reference-chart-grid" />{(hasData || tick === 0) && <text x="53" y={227 - tick * 47.5} textAnchor="end">{manager ? new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 }).format(top * tick / 4 / 100) : Math.round(top * tick / 4)}</text>}</g>)}
      {hasData && <><path d={line + " L782,222 L68,222 Z"} className="reference-chart-area" /><path d={line} className="reference-chart-line" />{points.filter((_, index) => dates.includes(index)).map(point => <circle key={point.x} cx={point.x} cy={point.y} r="3.5" className="reference-chart-point" />)}</>}
      {dates.map(index => <text key={index} x={points[index].x} y="250" textAnchor={index === 0 ? "start" : index === data.length - 1 ? "end" : "middle"}>{data[index].label}</text>)}
    </svg>
    {!hasData && <div className="reference-chart-empty"><strong>{manager ? "Ainda sem recebimentos" : "Ainda sem pedidos"}</strong><span>Os registros do período aparecerão aqui.</span></div>}
  </div>;
}
export default function Dashboard({ products, orders, items, entries, member, onOrders, onProducts, onNewOrder, onFinance, onOrder }: Props) {
  const [days, setDays] = useState(30);
  const connected = !!member, manager = member?.role !== "staff";
  const since = new Date(); since.setHours(0, 0, 0, 0); since.setDate(since.getDate() - days + 1);
  const until = new Date(); until.setHours(23, 59, 59, 999);
  const scoped = orders.filter(order => new Date(order.created_at) >= since && new Date(order.created_at) <= until);
  const finance = entries.filter(entry => new Date(entry.occurred_on + "T12:00:00") >= since && new Date(entry.occurred_on + "T12:00:00") <= until);
  const income = finance.filter(entry => entry.kind === "income").reduce((sum, entry) => sum + entry.amount, 0);
  const paid = scoped.filter(order => order.status === "paid").reduce((sum, order) => sum + order.total, 0);
  const previousStart = new Date(since); previousStart.setDate(previousStart.getDate() - days);
  const previousIncome = entries.filter(entry => entry.kind === "income" && new Date(entry.occurred_on + "T12:00:00") >= previousStart && new Date(entry.occurred_on + "T12:00:00") < since).reduce((sum, entry) => sum + entry.amount, 0);
  const growth = manager && previousIncome > 0 ? (income - previousIncome) / previousIncome * 100 : null;
  const chart: Day[] = Array.from({ length: days }, (_, index) => {
    const date = new Date(since); date.setDate(date.getDate() + index);
    const key = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
    return { label: date.toLocaleDateString("pt-BR", { day: "numeric", month: "short" }).replace(" de ", " "), value: manager ? finance.filter(entry => entry.kind === "income" && entry.occurred_on === key).reduce((sum, entry) => sum + entry.amount, 0) : scoped.filter(order => new Date(order.created_at).toLocaleDateString("en-CA") === date.toLocaleDateString("en-CA")).length };
  });
  const tasks = [
    { icon: "orders", count: orders.filter(order => order.status === "pending").length, label: "pedidos aguardando", action: onOrders },
    { icon: "finance", count: orders.filter(order => order.status === "confirmed").length, label: "pagamentos a conferir", action: onOrders },
    ...(manager ? [
      { icon: "stock", count: products.filter(product => product.active && product.stock <= 2).length, label: "produtos com estoque baixo", action: () => onProducts("low") },
      { icon: "alert", count: products.filter(product => product.category === "Seminovo" && product.battery_health == null).length, label: "baterias a informar", action: () => onProducts("battery") },
    ] : []),
  ];
  return <div className="reference-dashboard">
    <header className="studio-page-heading"><div><h1>{manager ? "Visão geral" : "Meus atendimentos"}</h1><p>Um bom dia para cuidar da sua loja.</p></div><div className="reference-page-actions"><AdminSelect aria-label="Período dos indicadores" value={days} onChange={event => setDays(Number(event.target.value))}><option value={7}>Últimos 7 dias</option><option value={30}>Últimos 30 dias</option><option value={90}>Últimos 90 dias</option></AdminSelect><button className="studio-primary" disabled={!connected} onClick={onNewOrder}><span aria-hidden="true">+</span> Nova venda</button></div></header>
    <section className="reference-summary" aria-label="Resumo da operação"><div className="reference-summary-income"><span>{manager ? "Recebimentos" : "Minhas vendas pagas"}</span><div><strong>{connected ? money(manager ? income : paid) : "—"}</strong>{growth !== null && <span className={"reference-growth " + (growth < 0 ? "is-negative" : "")}>{growth >= 0 ? "↑" : "↓"} {Math.abs(growth).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%</span>}</div></div><button className="admin-quiet" onClick={onOrders}><strong>{connected ? scoped.length : "—"}</strong><span>{manager ? "pedidos" : "meus pedidos"}</span></button><button className="admin-quiet" onClick={() => onProducts("all")}><strong>{connected ? products.reduce((sum, product) => sum + product.stock, 0) : "—"}</strong><span>em estoque</span></button></section>
    <div className="reference-dashboard-grid"><section className="reference-panel reference-movement"><header><h2>{manager ? "Movimento da loja" : "Meus pedidos"}</h2>{manager && <button className="admin-quiet" onClick={onFinance}>Ver financeiro <AdminIcon name="external" /></button>}</header><MovementChart data={chart} manager={manager} /></section><section className="reference-today"><h2>Para hoje</h2><div>{tasks.map(task => <button key={task.label} className="admin-quiet" onClick={task.action}><AdminIcon name={task.icon} /><span><strong>{task.count}</strong> {task.label}</span><span aria-hidden="true">›</span></button>)}</div></section></div>
    <section className="reference-panel reference-recent"><header><h2>Últimos pedidos</h2><button className="admin-quiet" onClick={onOrders}>Ver todos <AdminIcon name="external" /></button></header><div className="admin-table-wrap"><table><thead><tr><th>Cliente</th><th>Produto</th><th>Responsável</th><th>Total</th><th>Situação</th></tr></thead><tbody>{orders.slice(0, 5).map(order => {
      const lines = items.filter(item => item.order_id === order.id), product = products.find(product => product.id === lines[0]?.product_id);
      return <tr key={order.id}><td><button className="premium-text-button" onClick={() => onOrder(order)}>{order.customer}</button></td><td><span className="reference-order-product">{product && <img src={product.photos[0]} width={35} height={40} alt="" />}<span>{lines[0]?.name || "Ver itens do pedido"}{lines.length > 1 && <small> + {lines.length - 1} {lines.length === 2 ? "item" : "itens"}</small>}</span></span></td><td>{order.seller_name || "Registro anterior"}</td><td>{money(order.total)}</td><td><span className={"admin-status is-" + order.status}>{{ pending: "Aguardando", confirmed: "Confirmado", paid: "Pago", cancelled: "Cancelado" }[order.status]}</span></td></tr>;
    })}{orders.length === 0 && <tr><td colSpan={5}><div className="reference-table-empty"><strong>Seus pedidos ficam aqui.</strong><span>Registre uma venda para acompanhar o atendimento.</span></div></td></tr>}</tbody></table></div></section>
  </div>;
}
