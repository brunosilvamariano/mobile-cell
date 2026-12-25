"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useStore } from "@/components/store/StoreProvider";
import { money } from "@/lib/format";
import { getSupabase } from "@/lib/supabase/browser";
import InvoiceSummary from "../invoices/InvoiceSummary";
import PurchaseProductCorrection, { type PurchaseCorrectionInput } from "./PurchaseProductCorrection";
import { mutate } from "../service";
import type { AdminProduct } from "../types";
import AdminDialog from "../AdminDialog";
import AdminDrawerHeader from "../AdminDrawerHeader";
import AdminIcon from "../AdminIcon";
import { reportToday } from "../report-period";
import { displayCustomerPhone, whatsappUrl } from "../receipts/whatsapp";
import { loadOperationTicket, processOperationTicket } from "./service";
import { operationKindLabels, operationStatusLabels, type OperationAction, type OperationTicketDetail } from "./types";
import { assertTicketScope, availableTicketActions, ticketActionLabel, ticketDate, ticketEventLabel, ticketTime } from "./ticket-presentation";
import "./ticket-details.css";

type Props = { id: string; manager: boolean; products: AdminProduct[]; onClose: () => void; onSaved: () => Promise<void>; onOpenOrder?: (id: string) => void };
const actionNotices: Record<OperationAction, string> = {
  receive_stock: "Entrada dos itens registrada no estoque.", pay_purchase: "Pagamento da compra registrado no financeiro.",
  close: "Atendimento concluído e mantido no histórico.", cancel: "Protocolo cancelado e mantido no histórico.",
};

export default function OperationTicketDetails({ id, manager, products, onClose, onSaved, onOpenOrder }: Props) {
  const store = useStore(), key = store.id + ":" + id;
  const scope = useRef(key), revision = useRef(0), alive = useRef(true), submitting = useRef<string | null>(null), actionAnchor = useRef<HTMLFormElement>(null);
  scope.current = key;
  const [detail, setDetail] = useState<OperationTicketDetail | null>(null);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [pdfBusy, setPdfBusy] = useState(false);
  const [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [action, setAction] = useState<OperationAction | null>(null), [note, setNote] = useState(""), [date, setDate] = useState(reportToday);
  const [correcting,setCorrecting] = useState(false);
  const reload = useCallback(async () => {
    const request = ++revision.current, requestKey = store.id + ":" + id;
    setLoading(true); setDetail(null);
    try {
      const data = await loadOperationTicket(store.id, id);
      assertTicketScope(data, store.id, id);
      if (!alive.current || scope.current !== requestKey || request !== revision.current) return;
      setDetail(data);
    } finally { if (alive.current && scope.current === requestKey && request === revision.current) setLoading(false); }
  }, [store.id, id]);
  useEffect(() => {
    alive.current = true; setDetail(null); setLoading(true); setBusy(false); setPdfBusy(false); setAction(null); setCorrecting(false); setNote(""); setNotice(""); setError("");
    void reload().catch(e => { if (alive.current && scope.current === key) setError(e instanceof Error ? e.message : "Não foi possível carregar este protocolo."); });
    return () => { alive.current = false; revision.current++; };
  }, [reload, key]);
  useEffect(() => { if (action) actionAnchor.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }, [action]);
  const current = detail?.ticket.id === id && detail.ticket.store_id === store.id ? detail : null;
  const ticket = current?.ticket;
  const actions = current ? availableTicketActions(current.ticket, current.items, manager) : [];
  const working = busy || pdfBusy;
  const contactLink = ticket ? whatsappUrl(ticket.contact, "Olá! Aqui é da " + store.name + ". Vamos falar sobre o protocolo " + ticket.number + "?") : null;
  const units = current?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0;

  function beginAction(next: OperationAction) {
    if (working || loading || !actions.includes(next)) return;
    setAction(next); setCorrecting(false); setNote(""); setDate(reportToday()); setError(""); setNotice("");
  }
  async function correctProducts(input: PurchaseCorrectionInput) {
    if (!manager || !current || ticket?.kind !== "purchase" || !ticket.received_at || !["open","resolved"].includes(ticket.status) || submitting.current === key || working || loading) return;
    submitting.current=key;setBusy(true);setError("");setNotice("");let registered=false;
    try {
      await mutate(store.id,"correct_purchase_products",{...input,p_id:id});registered=true;
      await Promise.all([reload(),onSaved()]);
      if(alive.current && scope.current===key){setCorrecting(false);setNotice("Produtos corrigidos e estoque transferido. O pagamento da compra foi preservado.");}
    } catch(e) {
      if(alive.current && scope.current===key){setError(registered ? "A correção foi registrada. Atualize o protocolo para conferir os vínculos e os saldos." : e instanceof Error ? e.message : "Não foi possível confirmar a correção. Atualize o protocolo antes de tentar novamente.");await reload().catch(()=>{});setCorrecting(false);}
    } finally {if(submitting.current===key)submitting.current=null;if(alive.current && scope.current===key)setBusy(false);}
  }
  async function download() {
    if (!current || working || loading) return;
    setPdfBusy(true); setError("");
    try {
      const { buildTicketPdf, ticketPdfFilename } = await import("./ticket-pdf");
      const bytes = await buildTicketPdf(current, { id: store.id, name: store.name, phone: store.phone, email: store.email, address: store.address, city: store.city });
      if (!alive.current || scope.current !== key) return;
      const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "application/pdf" })), anchor = document.createElement("a");
      anchor.href = url; anchor.download = ticketPdfFilename(current.ticket); document.body.append(anchor); anchor.click(); anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (e) { if (alive.current && scope.current === key) setError(e instanceof Error ? e.message : "Não foi possível gerar o PDF. Atualize o protocolo e tente novamente."); }
    finally { if (alive.current && scope.current === key) setPdfBusy(false); }
  }
  async function downloadXml() {
    if (!current?.invoice || working || loading) return;
    setPdfBusy(true); setError("");
    try {
      const client = getSupabase(store.id); if (!client) throw new Error("Conecte o painel para baixar o documento.");
      const result = await client.from("tenant_purchase_invoices").select("xml_original").eq("store_id",store.id).eq("ticket_id",id).single();
      if (result.error || !result.data?.xml_original) throw new Error("Não foi possível baixar o XML original.");
      if (!alive.current || scope.current !== key) return;
      const url = URL.createObjectURL(new Blob([result.data.xml_original],{type:"application/xml;charset=utf-8"})), anchor = document.createElement("a");
      anchor.href = url; anchor.download = "compra-" + current.invoice.access_key + ".xml"; document.body.append(anchor); anchor.click(); anchor.remove(); window.setTimeout(() => URL.revokeObjectURL(url),30000);
    } catch (failure) { if(alive.current && scope.current === key) setError(failure instanceof Error ? failure.message : "Não foi possível baixar o documento."); }
    finally { if(alive.current && scope.current === key) setPdfBusy(false); }
  }

  return <AdminDialog onClose={() => { if (!working) onClose(); }} labelledBy="operation-ticket-title"><div className="admin-modal-inner operation-ticket-details">
    <AdminDrawerHeader titleId="operation-ticket-title" title={ticket ? "Protocolo " + ticket.number : "Protocolo da operação"} eyebrow="CONTROLE DA LOJA" description={ticket ? operationKindLabels[ticket.kind] : "Carregando as informações do atendimento."} busy={working} onClose={onClose}/>
    {loading && <p role="status" className="ticket-loading">Atualizando o protocolo…</p>}
    {ticket && current && <div aria-busy={loading}>
      <div className="ticket-detail-badges"><span className={"ticket-detail-kind is-" + ticket.kind}>{operationKindLabels[ticket.kind]}</span><span className={"ticket-detail-status is-" + ticket.status}>{operationStatusLabels[ticket.status]}</span>{ticket.legacy && <span className="ticket-detail-legacy">Registro anterior</span>}</div>
      <section className="ticket-detail-section" aria-label="Identificação da operação"><header><AdminIcon name="orders"/><h3>Dados do protocolo</h3></header>
        <dl className="ticket-detail-data"><div><dt>{ticket.kind === "purchase" ? "Fornecedor" : "Cliente / atendimento"}</dt><dd>{ticket.party_name || "Não informado"}</dd>{ticket.contact && <small>{displayCustomerPhone(ticket.contact)}</small>}</div><div><dt>Data da ocorrência</dt><dd>{ticketDate(ticket.occurred_on)}</dd></div><div><dt>Responsável pelo registro</dt><dd>{ticket.actor_name}</dd></div><div><dt>Protocolo registrado em</dt><dd>{ticketTime(ticket.created_at)}</dd></div></dl>
        {ticket.title && <p className="ticket-detail-subject">{ticket.title}</p>}
        <div className="ticket-detail-reason"><span>Motivo / observações</span><p>{ticket.reason || "Sem observações adicionais."}</p></div>
        {ticket.resolution && <div className="ticket-detail-reason is-resolution"><span>Conclusão do atendimento</span><p>{ticket.resolution}</p></div>}
        {ticket.legacy && <p className="ticket-detail-note">Este protocolo organiza um registro anterior. A data da ocorrência e o histórico original foram preservados.</p>}
        {ticket.order_id && onOpenOrder && <button type="button" className="admin-quiet ticket-origin-link" disabled={working} onClick={() => { onClose(); onOpenOrder(ticket.order_id!); }}>Abrir pedido de origem #{ticket.order_id.slice(0, 8)} <AdminIcon name="external"/></button>}
      </section>
      {current.invoice && <><InvoiceSummary invoice={current.invoice.document} mappings={current.invoice.mappings}/><button type="button" className="admin-quiet invoice-original-action" disabled={working || loading} onClick={() => void downloadXml()}><AdminIcon name="download"/>Baixar XML original da compra</button></>}
      {!current.invoice && current.items.length > 0 && <section className="ticket-detail-section" aria-label="Itens do protocolo"><header><AdminIcon name="products"/><h3>Produtos vinculados</h3><small>{units} {units === 1 ? "unidade" : "unidades"}</small></header><div className="admin-table-wrap"><table className="ticket-detail-items"><thead><tr><th>Produto</th><th>Qtd.</th><th>Unitário</th><th>Subtotal</th></tr></thead><tbody>{current.items.map(item => <tr key={item.id}><td>{item.name}</td><td>{item.quantity}</td><td>{money(item.unit_amount)}</td><td>{money(item.unit_amount * item.quantity)}</td></tr>)}</tbody></table></div></section>}
      <section className="ticket-detail-section" aria-label="Situação registrada"><header><AdminIcon name="history"/><h3>Situação registrada</h3></header><div className="ticket-reference-amount"><span>{ticket.kind === "purchase" ? "Valor da compra" : "Valor de referência"}</span><strong>{money(ticket.amount)}</strong></div>
        {ticket.kind === "purchase" && <dl className="ticket-process-summary"><div className={ticket.received_at ? "is-done" : ""}><dt>Entrada no estoque</dt><dd>{ticket.received_at ? "Registrada em " + ticketDate(ticket.received_at) : "Aguardando recebimento"}</dd></div><div className={ticket.paid_on ? "is-done" : ""}><dt>Pagamento da compra</dt><dd>{ticket.paid_on ? "Registrado em " + ticketDate(ticket.paid_on) : "Aguardando pagamento"}</dd></div></dl>}
        {ticket.kind === "return" && <p className="ticket-detail-note">{ticket.received_at ? "Retorno dos itens ao estoque registrado em " + ticketTime(ticket.received_at) + "." : "O retorno dos produtos ao estoque ainda não foi registrado."} O reembolso é acompanhado nos recebimentos e estornos do pedido.</p>}
        {!manager && ticket.status === "open" && <p className="ticket-detail-note">O responsável pela loja pode registrar o recebimento dos itens, o pagamento da compra ou a conclusão deste atendimento.</p>}
        {actions.length > 0 && <div className="ticket-process-actions" aria-label="Ações do protocolo">{actions.map(option => <button key={option} type="button" className={option === "cancel" ? "admin-quiet ticket-cancel-action" : "admin-quiet"} disabled={working || loading} onClick={() => beginAction(option)}>{ticketActionLabel(option, ticket)}</button>)}</div>}
      </section>
      {manager && ticket.kind === "purchase" && ticket.received_at && ["open","resolved"].includes(ticket.status) && current.items.length>0 && <section className="ticket-detail-section purchase-correction-section"><header><AdminIcon name="products"/><h3>Correção dos produtos</h3></header>{correcting ? <PurchaseProductCorrection key={key+":"+(ticket.products_revision ?? 0)} detail={current} products={products} busy={working} onCancel={()=>{setCorrecting(false);setError("");}} onSubmit={correctProducts}/> : <><p className="ticket-detail-note">Vinculou o recebimento ao modelo errado? Transfira as unidades para o produto correto, mantendo os valores e o pagamento já registrado.</p><button type="button" className="admin-quiet" disabled={working || loading} onClick={()=>{setAction(null);setCorrecting(true);setError("");setNotice("");}}>Corrigir produtos da compra</button></>}</section>}
      {action && actions.includes(action) && <form ref={actionAnchor} className={"ticket-process-form" + (action === "cancel" ? " is-cancellation" : "")} onSubmit={async event => {
        event.preventDefault(); if (submitting.current === key || working || loading || !current || !actions.includes(action)) return;
        const form = new FormData(event.currentTarget), freshNote = String(form.get("note") ?? "").trim(), freshDate = String(form.get("date") ?? reportToday());
        if (freshNote.length < 5 || freshNote.length > 1000) { setError("Descreva o registro com 5 a 1.000 caracteres."); return; }
        submitting.current = key; setBusy(true); setError(""); setNotice("");
        let registered = false;
        try {
          await processOperationTicket(store.id, id, action, freshNote, freshDate); registered = true;
          await Promise.all([reload(), onSaved()]);
          if (alive.current && scope.current === key) { setAction(null); setNote(""); setNotice(actionNotices[action]); }
        } catch (e) {
          if (alive.current && scope.current === key) {
            setError(registered ? "A ação foi registrada. Atualize o protocolo para conferir a situação atual." : e instanceof Error ? e.message : "Não foi possível confirmar esta ação. Atualize o protocolo antes de tentar novamente.");
            await reload().catch(() => {});
          }
        } finally { if (submitting.current === key) submitting.current = null; if (alive.current && scope.current === key) setBusy(false); }
      }}><header><span>CONFIRME ESTE REGISTRO</span><h3>{ticketActionLabel(action, ticket)}</h3></header>
        {action === "receive_stock" ? <p>{units} {units === 1 ? "unidade será adicionada" : "unidades serão adicionadas"} ao estoque dos produtos deste protocolo. Registre somente depois de conferir os aparelhos recebidos.</p> : action === "pay_purchase" ? <p>Será registrada uma saída de {money(ticket.amount)} no financeiro. Confirme somente um pagamento já realizado pela loja.</p> : action === "close" ? <p>A conclusão encerra o atendimento e preserva o histórico. Ela não registra retorno ao estoque nem reembolso.</p> : <p>O protocolo será marcado como cancelado e seu histórico será preservado.</p>}
        {action === "pay_purchase" && <label>Data do pagamento<input type="date" name="date" value={date} max={reportToday()} required disabled={busy} onChange={event => setDate(event.target.value)}/></label>}
        <label>{action === "close" ? "Como o atendimento foi resolvido?" : action === "cancel" ? "Motivo do cancelamento" : "Observações do registro"}<textarea name="note" value={note} onChange={event => setNote(event.target.value)} minLength={5} maxLength={1000} rows={3} required disabled={busy} placeholder="Descreva o que foi conferido e quem participou do atendimento."/></label><footer><button type="button" className="admin-quiet" disabled={busy} onClick={() => { setAction(null); setNote(""); setError(""); }}>Voltar</button><button type="submit" disabled={busy || loading}>{busy ? "Registrando…" : "Confirmar registro"}</button></footer>
      </form>}
      <section className="ticket-detail-section ticket-event-history" aria-label="Histórico do protocolo"><header><AdminIcon name="history"/><h3>Histórico do protocolo</h3></header>{[...current.events].sort((a, b) => a.created_at.localeCompare(b.created_at)).map(event => <article key={event.id}><i aria-hidden="true"/><div><strong>{ticketEventLabel(event.action)}</strong><span>{ticketTime(event.created_at)} · {event.actor_name}</span>{event.note && <p>{event.note}</p>}</div></article>)}{!current.events.length && <p className="ticket-detail-note">Nenhum evento adicional registrado.</p>}</section>
      <div className="ticket-document-actions"><button type="button" className="admin-quiet" disabled={working || loading} onClick={() => void download()}><AdminIcon name="download"/>{pdfBusy ? "Preparando PDF…" : "Baixar protocolo PDF"}</button>{contactLink && <a href={contactLink} target="_blank" rel="noopener noreferrer">WhatsApp {ticket.kind === "purchase" ? "do fornecedor" : "do cliente"} <AdminIcon name="external"/></a>}</div><p className="ticket-detail-note">O PDF reúne a situação atual e o histórico deste protocolo. Para enviar o arquivo pelo WhatsApp, baixe-o e anexe na conversa.</p>
    </div>}
    {error && <p className="admin-error" role="alert">{error}</p>}{notice && <p className="ticket-detail-notice" role="status">{notice}</p>}
    <footer className="ticket-detail-footer"><button type="button" className="admin-quiet" disabled={working || loading} onClick={() => { setError(""); void reload().catch(e => { if (alive.current && scope.current === key) setError(e instanceof Error ? e.message : "Não foi possível atualizar o protocolo."); }); }}>Atualizar protocolo</button><button type="button" disabled={working} onClick={onClose}>Fechar protocolo</button></footer>
  </div></AdminDialog>;
}
