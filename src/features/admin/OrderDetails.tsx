"use client";
import { useStore } from "@/components/store/StoreProvider";
import AdminDialog from "./AdminDialog";
import type { Order, OrderItem } from "./types";
import { money } from "@/lib/format";
import {useEffect,useState} from "react";
import {getSupabase} from "@/lib/supabase/browser";
import type {OrderEvent} from "./types";
export default function OrderDetails({
  order,
  items,
  onClose,
}: {
  order: Order;
  items: OrderItem[];
  onClose: () => void;
}) {
  const store = useStore();
  const [events,setEvents]=useState<OrderEvent[]>([]);
  const [historyError,setHistoryError]=useState(false);
  useEffect(()=>{let alive=true;setEvents([]);setHistoryError(false);void getSupabase(store.id)?.from("tenant_order_events").select("*").eq("store_id",store.id).eq("order_id",order.id).order("created_at").then(({data,error})=>{if(alive){setEvents((data||[]) as OrderEvent[]);setHistoryError(!!error);}});return()=>{alive=false;};},[store.id,order.id]);
  return (
    <AdminDialog onClose={onClose} labelledBy="order-details-title">
      <div className="admin-modal-inner">
        <header>
          <h2 id="order-details-title">Pedido #{order.id.slice(0, 8)}</h2>
          <button className="admin-quiet" onClick={onClose}>
            Fechar
          </button>
        </header>
        <p>
          <strong>{order.customer}</strong>
          <br />
          {order.contact}
        </p>
        <div className="premium-order-owner"><span>Responsável pela venda</span><strong>{order.seller_name||"Registro anterior"}</strong><small>Vinculado automaticamente ao login que registrou o pedido.</small></div>
        <div className="admin-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Produto</th>
                <th>Qtd.</th>
                <th>Unitário</th>
                <th>Subtotal</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td>{item.name}</td>
                  <td>{item.quantity}</td>
                  <td>{money(item.unit_price)}</td>
                  <td>{money(item.unit_price * item.quantity)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="admin-order-total">
          <span>Total à vista</span>
          <strong>{money(order.total)}</strong>
        </div>
        {order.notes && <p>{order.notes}</p>}
        <section className="premium-timeline"><h3>Histórico do atendimento</h3>{events.map(event=><article key={event.id}><i/><div><strong>{event.previous_status?{pending:"Aguardando",confirmed:"Pedido confirmado",paid:"Pagamento registrado",cancelled:"Pedido cancelado"}[event.status as Order["status"]]:"Pedido registrado"}</strong><span>{event.actor_name} · {new Date(event.created_at).toLocaleString("pt-BR")}</span></div></article>)}{!events.length&&<p>{historyError?"Não foi possível carregar o histórico. Feche e abra o pedido para tentar novamente.":"Nenhum evento adicional registrado."}</p>}</section>
      </div>
    </AdminDialog>
  );
}
