"use client";
import { useEffect, useState } from "react";
import { useStore } from "@/components/store/StoreProvider";
import { getSupabase } from "@/lib/supabase/browser";
import type { Order } from "../types";
import { operationKindLabels, type OperationTicket } from "./types";
import "./order-operation-links.css";

export default function OrderOperationLinks({ order, disabled, onOpen, onReturn }: { order: Order; disabled: boolean; onOpen?: (id: string) => void; onReturn?: () => void }) {
  const store = useStore(), [tickets, setTickets] = useState<OperationTicket[]>([]), [error, setError] = useState(""), [loading, setLoading] = useState(true), [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true; setTickets([]); setError(""); setLoading(true);
    const client = getSupabase(store.id);
    if (!client) { setLoading(false); return; }
    void client.from("tenant_operation_tickets").select("*").eq("store_id", store.id).eq("order_id", order.id).order("created_at", { ascending: false }).limit(50).then(({ data, error: failure }) => {
      if (!active) return;
      setLoading(false);
      if (failure) setError("Não foi possível carregar os protocolos deste atendimento.");
      else setTickets((data ?? []).filter(row => row.store_id === store.id && row.order_id === order.id));
    }, () => { if (active) { setLoading(false); setError("Não foi possível carregar os protocolos deste atendimento."); } });
    return () => { active = false; };
  }, [store.id, order, retry]);
  return <section className="order-detail-section order-operation-links" aria-label="Protocolos deste atendimento"><header><h3>Protocolos deste atendimento</h3>{onReturn && ["confirmed", "paid"].includes(order.status) && <button type="button" className="admin-quiet" disabled={disabled} onClick={onReturn}>Abrir devolução</button>}</header>
    {loading && <p role="status">Consultando protocolos…</p>}{error && <p role="alert">{error} <button type="button" className="admin-quiet" onClick={() => setRetry(value => value + 1)}>Tentar novamente</button></p>}
    {tickets.map(ticket => <button type="button" className="admin-quiet order-operation-link" disabled={disabled || !onOpen} onClick={() => onOpen?.(ticket.id)} key={ticket.id}><span><strong>{ticket.number}</strong><small>{operationKindLabels[ticket.kind]}</small></span><span aria-hidden="true">↗</span></button>)}
    {!loading && !error && !tickets.length && <p>O protocolo da venda aparece após a confirmação do pedido.</p>}
    {tickets.length === 50 && <p>Mostrando os 50 protocolos mais recentes. Consulte os demais na seção Protocolos.</p>}
  </section>;
}
