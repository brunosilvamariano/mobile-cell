"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useStore } from "@/components/store/StoreProvider";
import { getSupabase } from "@/lib/supabase/browser";
import { money } from "@/lib/format";
import AdminDialog from "./AdminDialog";
import AdminDrawerHeader from "./AdminDrawerHeader";
import AdminSelect from "./AdminSelect";
import AdminIcon from "./AdminIcon";
import type { Order, OrderEvent, OrderInstallment, OrderItem, OrderPayment, ReceiptMethod, PixSettings } from "./types";
import { mutate } from "./service";
import { activePayment, dateWithOffset, installmentLabel, paymentMethodLabels, receiptMethods, receivedTotal, shortDate, todayLocal } from "./order-payments";
import ReceiptActions from "./receipts/ReceiptActions";
import { normalizeReceipt } from "./receipts/receipt-data";
import { displayCustomerPhone, whatsappUrl } from "./receipts/whatsapp";
import { WhatsAppIcon } from "@/components/ui/Icons";
import PixPaymentCode from "./pix/PixPaymentCode";
import { loadPixSettings } from "./pix/settings-service";
import OrderOperationLinks from "./operations/OrderOperationLinks";
import CancelOrderDialog from "./operations/CancelOrderDialog";
import "./order-details.css";

type Props = { order: Order; items: OrderItem[]; manager: boolean; onSaved: () => Promise<void>; onClose: () => void; onOpenTicket?: (id: string) => void; onReturn?: () => void };
const statusLabels = { pending: "Aguardando confirmação", confirmed: "Confirmado", paid: "Pago", cancelled: "Cancelado" };

function OrderSectionHeading({ step, title, icon }: { step: string; title: string; icon: string }) {
  return <header className="order-section-heading"><span aria-hidden="true">{step}</span><h3>{title}</h3><AdminIcon name={icon}/></header>;
}

export default function OrderDetails({ order, items, manager, onSaved, onClose, onOpenTicket, onReturn }: Props) {
  const store = useStore();
  const [events, setEvents] = useState<OrderEvent[]>([]);
  const [installments, setInstallments] = useState<OrderInstallment[]>([]);
  const [payments, setPayments] = useState<OrderPayment[]>([]);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false);
  const [dataReady, setDataReady] = useState(false);
  const [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [receiving, setReceiving] = useState<OrderInstallment | null>(null);
  const [voiding, setVoiding] = useState<OrderPayment | null>(null);
  const [paidOn, setPaidOn] = useState(todayLocal), [method, setMethod] = useState<ReceiptMethod>("pix");
  const [lastReceipt, setLastReceipt] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [pix, setPix] = useState<PixSettings | null>(null), [pixLoading, setPixLoading] = useState(true), [pixError, setPixError] = useState("");
  const receiveAnchor = useRef<HTMLDivElement>(null), pixRevision = useRef(0);
  const paymentRequest = useRef("");
  const revision = useRef(0), alive = useRef(true);
  const reload = useCallback(async () => {
    const request = ++revision.current;
    setLoading(true); setDataReady(false);
    const client = getSupabase(store.id);
    if (!client) throw new Error("Banco não configurado.");
    const [history, schedule, receipts] = await Promise.all([
      client.from("tenant_order_events").select("*").eq("store_id", store.id).eq("order_id", order.id).order("created_at"),
      client.from("tenant_order_installments").select("*").eq("store_id", store.id).eq("order_id", order.id).order("number"),
      client.from("tenant_order_payments").select("*").eq("store_id", store.id).eq("order_id", order.id).order("created_at", { ascending: false }),
    ]);
    if (!alive.current || request !== revision.current) return;
    const failure = [history, schedule, receipts].find(result => result.error);
    if (failure?.error) { setLoading(false); throw new Error("Não foi possível carregar os pagamentos e o histórico. Tente atualizar."); }
    setEvents(history.data || []); setInstallments(schedule.data || []); setPayments(receipts.data || []);
    setDataReady(true);
    setLoading(false);
  }, [store.id, order.id]);
  useEffect(() => {
    alive.current = true; setLoading(true); setDataReady(false); setError(""); setEvents([]); setInstallments([]); setPayments([]);
    void reload().catch(e => { if (alive.current) { setError(e.message); setLoading(false); } });
    return () => { alive.current = false; revision.current++; };
  }, [reload]);
  const reloadPix = useCallback(async () => {
    const request = ++pixRevision.current; setPixLoading(true); setPixError(""); setPix(null);
    try { const data = await loadPixSettings(store.id); if (alive.current && request === pixRevision.current) setPix(data); }
    catch (e) { if (alive.current && request === pixRevision.current) setPixError(e instanceof Error ? e.message : "Não foi possível carregar o Pix."); }
    finally { if (alive.current && request === pixRevision.current) setPixLoading(false); }
  }, [store.id]);
  useEffect(() => { void reloadPix(); return () => { pixRevision.current++; }; }, [reloadPix]);
  useEffect(() => { if (receiving) receiveAnchor.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }, [receiving?.id]);
  const hasPlan = Boolean(order.payment_method);
  const received = hasPlan ? receivedTotal(payments, order.id) : order.status === "paid" ? order.total : 0;
  const balance = order.status === "cancelled" ? 0 : Math.max(0, order.total - received);
  const contactLink = whatsappUrl(order.contact, "Olá, " + order.customer + "! Aqui é da " + store.name + ". Vamos falar sobre seu pedido #" + order.id.slice(0, 8) + "?");
  const fixedMethod = receiving && receiving.number !== 0 && order.payment_method && order.payment_method !== "store_credit" ? order.payment_method : null;

  async function confirmOrder() {
    if (busy || loading || !dataReady) return;
    setBusy(true); setError(""); setNotice("");
    try { await mutate(store.id, "transition_order", { p_id: order.id, p_status: "confirmed" }); await Promise.all([reload(), onSaved()]); if (alive.current) setNotice("Venda confirmada. Os recebimentos já podem ser registrados."); }
    catch (e) { if (alive.current) { setError(e instanceof Error ? e.message : "Não foi possível confirmar a venda."); await reload().catch(() => {}); } }
    finally { if (alive.current) setBusy(false); }
  }
  function startReceive(row: OrderInstallment) {
    if (busy || loading || !dataReady) return;
    setReceiving(row); setVoiding(null); setError(""); setNotice(""); setPaidOn(todayLocal());
    setMethod(order.payment_method === "credit" && row.number !== 0 ? "credit" : order.payment_method === "cash" || order.payment_method === "debit" ? order.payment_method : "pix");
    paymentRequest.current = crypto.randomUUID();
  }

  return <AdminDialog onClose={() => { if (!busy) onClose(); }} labelledBy="order-details-title">
    <div className="admin-modal-inner order-details-drawer">
      <AdminDrawerHeader titleId="order-details-title" title={"Pedido #" + order.id.slice(0, 8)} eyebrow="ATENDIMENTO" description={"Registrado em " + new Date(order.created_at).toLocaleDateString("pt-BR")} onClose={onClose} busy={busy}/>
      <section className="order-detail-section order-customer-section is-information" aria-label="Dados do cliente">
      <OrderSectionHeading step="01" title="Cliente e atendimento" icon="customers"/>
      <div className="order-customer-summary">
        <div><h3>{order.customer}</h3><p>{displayCustomerPhone(order.contact)}</p></div>
        {contactLink && <a className="order-whatsapp-link" href={contactLink} target="_blank" rel="noreferrer"><WhatsAppIcon/>WhatsApp do cliente</a>}
        <span className={"admin-status is-" + order.status}>{statusLabels[order.status]}</span>
      </div>
      <div className="premium-order-owner"><span>Responsável pela venda</span><strong>{order.seller_name || "Registro anterior"}</strong></div>
      </section>
      <section className="order-detail-section is-products"><OrderSectionHeading step="02" title="Produtos do pedido" icon="products"/><div className="admin-table-wrap"><table><thead><tr><th>Produto</th><th>Qtd.</th><th>Unitário</th><th>Subtotal</th></tr></thead><tbody>{items.map(item => <tr key={item.id}><td>{item.name}</td><td>{item.quantity}</td><td>{money(item.unit_price)}</td><td>{money(item.unit_price * item.quantity)}</td></tr>)}</tbody></table></div></section>
      <section className="order-detail-section is-payment"><OrderSectionHeading step="03" title="Pagamento" icon="finance"/>{hasPlan && <p className="order-payment-method">{paymentMethodLabels[order.payment_method!]}{order.payment_method === "credit" ? " · " + order.installment_count + "× na maquininha" : ""}</p>}
        <div className="order-payment-totals"><div className="is-total"><span>Total da venda</span><strong>{money(order.total)}</strong></div><div className="is-received"><span>Recebido</span><strong>{dataReady ? money(received) : "—"}</strong></div><div className="is-balance"><span>Saldo em aberto</span><strong>{dataReady ? money(balance) : "—"}</strong></div></div>
        {hasPlan && order.status === "pending" && <div className="order-confirm-line"><p>Confirme a venda para reservar o estoque e registrar os recebimentos.</p><button type="button" disabled={busy || loading} onClick={() => void confirmOrder()}>Confirmar venda</button></div>}
        {hasPlan && order.payment_method === "credit" && <p className="order-field-note">Registre o pagamento após a transação na maquininha. O parcelamento do cartão é administrado pela operadora.</p>}
        {loading ? <p role="status">Carregando pagamentos…</p> : !hasPlan ? <p className="order-field-note">Pedido registrado antes do controle de parcelas. Seu histórico e o registro original de pagamento foram preservados.</p> : installments.length ? <div className="order-installment-list">{installments.map(row => {
          const paid = activePayment(payments, row.id), overdue = !paid && row.due_date < todayLocal() && order.status !== "cancelled";
          return <article key={row.id} className={(paid ? "is-received" : overdue ? "is-overdue" : "is-open") + (receiving?.id === row.id ? " is-selected" : "")}><div><strong>{installmentLabel(order, row.number)}</strong><small>{order.payment_method === "store_credit" || row.number === 0 ? "Vencimento " : "Data prevista "}{shortDate(row.due_date)}</small></div><strong>{money(row.amount)}</strong><span className={"order-payment-status" + (paid ? " is-received" : overdue ? " is-overdue" : "")}>{paid ? "Recebido em " + shortDate(paid.paid_on) : order.status === "cancelled" ? "Cancelado" : overdue ? "Vencido" : "Em aberto"}</span>{!paid && order.status === "confirmed" && <span className="order-payment-row-actions">{pix?.enabled && (row.number === 0 || order.payment_method === "pix" || order.payment_method === "store_credit") && <button className="admin-quiet" type="button" disabled={busy || !dataReady} onClick={() => { startReceive(row); setMethod("pix"); }}>QR Code Pix</button>}<button className="admin-quiet" type="button" disabled={busy || !dataReady} onClick={() => startReceive(row)}>Dar baixa</button></span>}</article>;
        })}</div> : <p className="order-field-note">O cronograma não está disponível. Atualize os pagamentos antes de continuar.</p>}
        {!loading && <button className="admin-quiet order-refresh" type="button" disabled={busy} onClick={() => { setLoading(true); setError(""); void reload().catch(e => { if (alive.current) { setError(e.message); setLoading(false); } }); }}>Atualizar pagamentos</button>}
      </section>
      {receiving && <div ref={receiveAnchor} className="order-receive-anchor"/>}
      {receiving && dataReady && !activePayment(payments, receiving.id) && order.status === "confirmed" && (fixedMethod || method) === "pix" && <section className="order-pix-collection" aria-label="Pix deste pagamento">
        {pixLoading ? <p role="status">Preparando o Pix da loja…</p> : pixError ? <><p role="alert">{pixError}</p><button type="button" className="admin-quiet" onClick={() => void reloadPix()}>Tentar carregar o Pix novamente</button></> : pix?.enabled ? <PixPaymentCode config={pix} amount={receiving.amount} reference={receiving.id} label={installmentLabel(order, receiving.number)}/> : <p>{manager ? "Cadastre a chave em Configurações → Pix da loja para gerar o QR Code deste pagamento." : "O QR Code Pix ainda não está habilitado. Peça ao responsável pela loja para configurar a chave."}</p>}
      </section>}
      {receiving && <form className="order-payment-form" onSubmit={async event => {
        event.preventDefault(); if (busy || loading || !dataReady) return; setBusy(true); setError(""); setNotice("");
        try {
          const id = await mutate(store.id, "receive_installment", { p_installment_id: receiving.id, p_paid_on: paidOn, p_method: fixedMethod || method, p_request_id: paymentRequest.current });
          if (typeof id !== "string") throw new Error("Não foi possível confirmar o recebimento. Atualize o pedido antes de tentar novamente.");
          await Promise.all([reload(), onSaved()]);
          if (alive.current) { setLastReceipt(id); setReceiving(null); setNotice("Recebimento registrado. O recibo está disponível abaixo."); }
        } catch (e) { if (alive.current) { setError(e instanceof Error ? e.message : "Não foi possível registrar o recebimento. Atualize o pedido antes de tentar novamente."); await reload().catch(() => {}); } }
        finally { if (alive.current) setBusy(false); }
      }}><header><span>REGISTRAR RECEBIMENTO</span><h3>{installmentLabel(order, receiving.number)} · {money(receiving.amount)}</h3><p>Confirme os dados do valor recebido pela loja.</p></header><div className="admin-form-grid"><label>Data do recebimento<input name="paid_on" type="date" value={paidOn} min={dateWithOffset(todayLocal(), -366)} max={todayLocal()} required disabled={busy} onChange={event => setPaidOn(event.target.value)}/></label><label>Forma de recebimento<AdminSelect name="receipt_method" value={fixedMethod || method} disabled={busy || Boolean(fixedMethod)} onChange={event => setMethod(event.target.value as ReceiptMethod)}>{receiptMethods.map(option => <option key={option} value={option}>{paymentMethodLabels[option]}</option>)}</AdminSelect></label></div><footer><button className="admin-quiet" type="button" disabled={busy} onClick={() => setReceiving(null)}>Cancelar baixa</button><button type="submit" disabled={busy || loading || !dataReady}>{busy ? "Registrando…" : "Confirmar recebimento"}</button></footer></form>}
      {dataReady && payments.length > 0 && <section className="order-detail-section order-receipt-list is-receipts"><OrderSectionHeading step="04" title="Recibos e recebimentos" icon="orders"/>{payments.map(payment => {
        const receipt = normalizeReceipt(payment.receipt);
        return <details key={payment.id} className={payment.voided_at ? "is-voided" : undefined} open={lastReceipt === payment.id ? true : undefined}><summary><div><strong>{payment.receipt_number}</strong><small>{shortDate(payment.paid_on)} · {payment.receiver_name}</small></div><strong>{money(payment.amount)}</strong><span>{payment.voided_at ? "Estornado" : "Ver recibo"}</span></summary><div className="order-receipt-body">{receipt ? <ReceiptActions receipt={receipt} voided={Boolean(payment.voided_at)}/> : <p>Recibo indisponível. Atualize os pagamentos para tentar novamente.</p>}{payment.voided_at ? <p className="order-field-note">Estorno registrado em {new Date(payment.voided_at).toLocaleDateString("pt-BR")}. Motivo: {payment.void_reason}</p> : manager && <button className="admin-quiet order-void-action" type="button" disabled={busy} onClick={() => { setVoiding(payment); setReceiving(null); setError(""); setNotice(""); }}>Registrar estorno</button>}</div></details>;
      })}</section>}
      {voiding && <form className="order-payment-form is-reversal" onSubmit={async event => {
        event.preventDefault(); if (busy || loading || !dataReady) return; const data = new FormData(event.currentTarget); setBusy(true); setError(""); setNotice("");
        try { await mutate(store.id, "void_order_payment", { p_payment_id: voiding.id, p_reason: String(data.get("reason") || "").trim() }); await Promise.all([reload(), onSaved()]); if (alive.current) { setVoiding(null); setNotice("Estorno registrado no financeiro. A parcela foi reaberta."); } }
        catch (e) { if (alive.current) { setError(e instanceof Error ? e.message : "Não foi possível registrar o estorno."); await reload().catch(() => {}); } }
        finally { if (alive.current) setBusy(false); }
      }}><header><span>ESTORNO DO RECEBIMENTO</span><h3>{voiding.receipt_number} · {money(voiding.amount)}</h3><p>Registre uma devolução realizada pela loja ou corrija uma baixa indevida. O histórico será preservado.</p></header><label>Motivo do estorno<textarea name="reason" minLength={5} maxLength={500} rows={3} required disabled={busy}/></label><footer><button className="admin-quiet" type="button" disabled={busy} onClick={() => setVoiding(null)}>Voltar</button><button type="submit" disabled={busy || loading || !dataReady}>{busy ? "Registrando…" : "Confirmar estorno do registro"}</button></footer></form>}
      {onOpenTicket && <OrderOperationLinks order={order} disabled={busy || loading} onOpen={onOpenTicket} onReturn={onReturn}/>}
      {order.notes && <section className="order-detail-section is-notes"><h3>Observações</h3><p className="order-notes">{order.notes}</p></section>}
      <section className="premium-timeline order-detail-section is-history"><OrderSectionHeading step="05" title="Histórico do atendimento" icon="history"/>{events.map(event => <article key={event.id}><i/><div><strong>{event.previous_status ? statusLabels[event.status as Order["status"]] || "Atendimento atualizado" : "Pedido registrado"}</strong><span>{event.actor_name} · {new Date(event.created_at).toLocaleString("pt-BR")}</span></div></article>)}{!events.length && !loading && <p>Nenhum evento adicional registrado.</p>}</section>
      {error && <p role="alert" className="admin-error">{error}</p>}{notice && <p role="status" className="order-detail-notice">{notice}</p>}
      {order.status !== "cancelled" && (order.status !== "paid" || manager) && <button type="button" className="admin-quiet" disabled={busy || loading} onClick={() => setCancelling(true)}>Cancelar pedido</button>}
      {cancelling && <CancelOrderDialog order={order} onClose={() => setCancelling(false)} onSaved={async () => { await onSaved(); await reload(); }}/>}
    </div>
  </AdminDialog>;
}
