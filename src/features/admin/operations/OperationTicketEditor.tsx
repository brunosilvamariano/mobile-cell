"use client";
import { useRef, useState } from "react";
import { useStore } from "@/components/store/StoreProvider";
import { formatContactPhone } from "@/lib/br";
import { money } from "@/lib/format";
import { formatMoneyInput } from "@/lib/money-input";
import AdminDialog from "../AdminDialog";
import AdminDrawerHeader from "../AdminDrawerHeader";
import AdminMoneyInput from "../AdminMoneyInput";
import AdminSelect from "../AdminSelect";
import { reportToday } from "../report-period";
import type { AdminProduct, Order, OrderItem } from "../types";
import { createOperationTicket } from "./service";
import { createTicketInput, purchaseTotal, type PurchaseLine } from "./operation-input";
import "./operations.css";

type Props = { kind: "purchase" | "return"; products: AdminProduct[]; orders: Order[]; items: OrderItem[]; initialOrderId?: string; onClose: () => void; onCreated: (id: string) => Promise<void> };
export default function OperationTicketEditor({ kind, products, orders, items, initialOrderId, onClose, onCreated }: Props) {
  const store = useStore(), request = useRef(crypto.randomUUID());
  const ownProducts = products.filter(row => row.store_id === store.id);
  const availableOrders = orders.filter(row => row.store_id === store.id && ["confirmed", "paid"].includes(row.status));
  const newLine = (id = ownProducts[0]?.id ?? ""): PurchaseLine => ({ key: crypto.randomUUID(), product_id: id, quantity: 1, unit_amount: ownProducts.find(row => row.id === id)?.cost ? formatMoneyInput(String(ownProducts.find(row => row.id === id)!.cost / 100)) : "" });
  const [lines, setLines] = useState<PurchaseLine[]>(() => [newLine()]);
  const [orderId, setOrderId] = useState(initialOrderId ?? availableOrders[0]?.id ?? "");
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [contact, setContact] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const order = availableOrders.find(row => row.id === orderId);
  const orderItems = items.filter(row => row.store_id === store.id && row.order_id === orderId);
  let total: number | null = null;
  try { total = kind === "purchase" ? purchaseTotal(lines) : orderItems.reduce((sum, row) => sum + (quantities[row.id] || 0) * row.unit_price, 0); } catch { /* Incomplete draft amounts remain editable. */ }
  function updateLine(key: string, patch: Partial<PurchaseLine>) { setLines(previous => previous.map(row => row.key === key ? { ...row, ...patch } : row)); setError(""); }
  return <AdminDialog labelledBy="operation-editor-title" onClose={() => { if (!busy) onClose(); }}><div className="admin-modal-inner operation-editor">
    <AdminDrawerHeader titleId="operation-editor-title" title={kind === "purchase" ? "Registrar compra de estoque" : "Abrir devolução"} eyebrow="PROTOCOLOS" description={kind === "purchase" ? "Registre o fornecedor e os itens. A entrada no estoque e o pagamento são confirmados depois, no protocolo." : "Identifique a venda, os produtos e o motivo para acompanhar o atendimento."} busy={busy} onClose={onClose}/>
    <form onSubmit={async event => {
      event.preventDefault(); if (busy) return; const form = new FormData(event.currentTarget); setBusy(true); setError("");
      try {
        const input = createTicketInput({ kind, requestId: request.current, storeId: store.id, partyName: String(form.get("party_name") ?? ""), contact, title: String(form.get("title") ?? ""), reason: String(form.get("reason") ?? ""), date: String(form.get("occurred_on") ?? ""), products: ownProducts, purchaseLines: lines, order, orderItems, returnQuantities: quantities });
        const id = await createOperationTicket(store.id, input); await onCreated(id);
      } catch (failure) { setError(failure instanceof Error ? failure.message : "Não foi possível confirmar o protocolo."); }
      finally { setBusy(false); }
    }}>
      {kind === "purchase" ? <div className="admin-form-grid"><label>Fornecedor<input name="party_name" required minLength={2} maxLength={160} disabled={busy} placeholder="Nome da pessoa ou empresa"/></label><label>Telefone / WhatsApp <small>Opcional</small><input type="tel" inputMode="tel" autoComplete="tel-national" value={contact} onChange={event => setContact(formatContactPhone(event.target.value))} maxLength={40} disabled={busy} placeholder="(47) 99999-9999"/></label></div> : <><label>Venda de origem<AdminSelect value={orderId} disabled={busy} required onChange={event => { setOrderId(event.target.value); setQuantities({}); setError(""); }}><option value="">Selecione uma venda</option>{availableOrders.map(row => <option value={row.id} key={row.id}>{row.customer} · #{row.id.slice(0, 8)} · {money(row.total)}</option>)}</AdminSelect></label>{order && <p className="operation-field-note">{order.customer} · Pedido #{order.id.slice(0, 8)}</p>}</>}
      <div className="admin-form-grid"><label>Data da ocorrência<input type="date" name="occurred_on" required defaultValue={reportToday()} max={reportToday()} disabled={busy}/></label><label>Documento ou referência <small>Opcional</small><input name="title" maxLength={160} disabled={busy} placeholder={kind === "purchase" ? "Pedido do fornecedor, nota ou referência" : "Referência do atendimento"}/></label></div>
      <section className="operation-editor-items"><h3>{kind === "purchase" ? "Produtos comprados" : "Produtos a devolver"}</h3>
        {kind === "purchase" ? <>{lines.map((row, index) => <div className="operation-purchase-line" key={row.key}><label>Produto {index + 1}<AdminSelect value={row.product_id} required disabled={busy} onChange={event => { const selected = ownProducts.find(product => product.id === event.target.value); updateLine(row.key, { product_id: event.target.value, unit_amount: selected?.cost ? formatMoneyInput(String(selected.cost / 100)) : "" }); }}>{ownProducts.map(product => <option key={product.id} value={product.id}>{product.name} · {product.category}</option>)}</AdminSelect></label><div className="admin-form-grid"><label>Quantidade<input type="number" min={1} max={1000000} step={1} required value={row.quantity} disabled={busy} onChange={event => updateLine(row.key, { quantity: Number(event.target.value) })}/></label><label>Custo unitário (R$)<AdminMoneyInput value={row.unit_amount} minCents={1} required disabled={busy} onValueChange={value => updateLine(row.key, { unit_amount: value })}/></label></div>{lines.length > 1 && <button type="button" className="admin-quiet operation-remove-line" disabled={busy} onClick={() => setLines(previous => previous.filter(line => line.key !== row.key))}>Remover produto {index + 1}</button>}</div>)}<button className="admin-quiet" type="button" disabled={busy || lines.length >= ownProducts.length || lines.length >= 100} onClick={() => { const next = ownProducts.find(product => !lines.some(row => row.product_id === product.id)); if (next) setLines(previous => [...previous, newLine(next.id)]); }}>+ Adicionar produto</button>{!ownProducts.length && <p className="operation-field-note">Cadastre os produtos no catálogo antes de registrar a compra.</p>}</> : <>{orderItems.map(row => <div className="operation-return-line" key={row.id}><label className="admin-check"><input type="checkbox" checked={Object.hasOwn(quantities,row.id)} disabled={busy} onChange={event => setQuantities(previous => { if (event.target.checked) return { ...previous, [row.id]: 1 }; const next = { ...previous }; delete next[row.id]; return next; })}/><span><strong>{row.name}</strong><small>{row.quantity} {row.quantity === 1 ? "unidade vendida" : "unidades vendidas"} · {money(row.unit_price)} por unidade</small></span></label>{Object.hasOwn(quantities,row.id) && <label>Quantidade a devolver<input type="number" min={1} max={row.quantity} step={1} value={quantities[row.id] || ""} required disabled={busy} onChange={event => setQuantities(previous => ({ ...previous, [row.id]: Number(event.target.value) }))}/></label>}</div>)}{!orderItems.length && <p className="operation-field-note">Selecione uma venda com produtos disponíveis no seu acesso.</p>}</>}
      </section>
      <label>Motivo / observações<textarea name="reason" rows={3} minLength={5} maxLength={1000} required disabled={busy} placeholder={kind === "purchase" ? "Descreva a compra e as condições combinadas com o fornecedor." : "Descreva o motivo da devolução e o estado dos produtos."}/></label>
      <div className="operation-editor-total"><span>{kind === "purchase" ? "Total da compra" : "Valor de referência dos itens"}</span><strong>{total === null ? "Preencha os valores" : money(total)}</strong></div>
      <p className="operation-field-note">{kind === "purchase" ? "Criar o protocolo não movimenta estoque nem registra uma saída de dinheiro. Confirme cada etapa quando ela acontecer." : "O protocolo acompanha a devolução. O retorno ao estoque exige confirmação do gestor; estornos e reembolsos são registrados separadamente no pagamento da venda."}</p>
      {error && <p className="admin-error" role="alert">{error}</p>}<footer className="admin-drawer-actions"><button type="button" className="admin-quiet" disabled={busy} onClick={onClose}>Cancelar</button><button type="submit" disabled={busy || (kind === "purchase" ? !ownProducts.length : !orderItems.length)}>{busy ? "Registrando…" : "Criar protocolo"}</button></footer>
    </form>
  </div></AdminDialog>;
}
