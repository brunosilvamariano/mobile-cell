"use client";
import { useState } from "react";
import { useStore } from "@/components/store/StoreProvider";
import AdminDialog from "../AdminDialog";
import AdminDrawerHeader from "../AdminDrawerHeader";
import { mutate } from "../service";
import type { Order } from "../types";

export default function CancelOrderDialog({ order, onClose, onSaved }: { order: Order; onClose: () => void; onSaved: () => Promise<void> }) {
  const store = useStore(), [busy, setBusy] = useState(false), [error, setError] = useState("");
  return <AdminDialog labelledBy="cancel-order-title" onClose={() => { if (!busy) onClose(); }}><div className="admin-modal-inner">
    <AdminDrawerHeader titleId="cancel-order-title" title="Cancelar pedido" eyebrow="PROTOCOLO DE CANCELAMENTO" description={order.customer + " · Pedido #" + order.id.slice(0, 8)} busy={busy} onClose={onClose}/>
    <form onSubmit={async event => {
      event.preventDefault(); if (busy) return; const form = new FormData(event.currentTarget), reason = String(form.get("reason") ?? "").trim();
      if (reason.length < 5 || reason.length > 1000) { setError("Informe o motivo com 5 a 1.000 caracteres."); return; }
      setBusy(true); setError("");
      try { await mutate(store.id, "cancel_order", { p_id: order.id, p_reason: reason }); await onSaved(); onClose(); }
      catch (failure) { setError(failure instanceof Error ? failure.message : "Não foi possível cancelar o pedido."); }
      finally { setBusy(false); }
    }}><label>Motivo do cancelamento<textarea name="reason" required minLength={5} maxLength={1000} rows={4} disabled={busy} placeholder="Descreva o motivo para manter o histórico deste atendimento."/></label><p className="operation-field-note">O cancelamento terá protocolo próprio com seu nome, data e motivo. Recebimentos existentes precisam ser estornados antes. O estoque reservado é devolvido conforme a situação da venda.</p>{error && <p role="alert" className="admin-error">{error}</p>}<footer className="admin-drawer-actions"><button type="button" className="admin-quiet" disabled={busy} onClick={onClose}>Manter pedido</button><button type="submit" disabled={busy}>{busy ? "Cancelando…" : "Confirmar cancelamento"}</button></footer></form>
  </div></AdminDialog>;
}
