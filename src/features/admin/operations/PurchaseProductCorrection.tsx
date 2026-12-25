"use client";
import { useRef, useState } from "react";
import AdminSelect from "../AdminSelect";
import type { AdminProduct } from "../types";
import { checkInvoiceModel, invoiceBindingAllowed, invoiceReviewKey } from "../invoices/invoice-model-match";
import type { OperationTicketDetail } from "./types";
import { correctionStockPreview, purchaseCorrectionRows, type CorrectionRow } from "./purchase-correction";

export type PurchaseCorrectionInput = { p_request_id: string; p_expected_revision: number; p_items: Record<string,unknown>[]; p_note: string };
type Props = { detail: OperationTicketDetail; products: AdminProduct[]; busy: boolean; onCancel: () => void; onSubmit: (input: PurchaseCorrectionInput) => Promise<void> };
export default function PurchaseProductCorrection({ detail,products,busy,onCancel,onSubmit }: Props) {
  const request = useRef<{ signature: string; id: string } | null>(null);
  const [initial] = useState(() => { try { return { rows:purchaseCorrectionRows(detail),error:"" }; } catch(e) { return { rows:[] as CorrectionRow[],error:e instanceof Error ? e.message : "Não foi possível conferir os itens." }; } });
  const [rows,setRows] = useState(initial.rows), [reason,setReason] = useState(""), [confirmed,setConfirmed] = useState(false), [reviews,setReviews] = useState<Record<string,string>>({});
  const ownProducts = products.filter(product => product.store_id === detail.ticket.store_id);
  const preview = correctionStockPreview(rows,ownProducts), changed = rows.some(row => row.product_id !== row.from_product_id);
  const checks = rows.map(row => {
    const product = ownProducts.find(product => product.id === row.product_id);
    const source = row.invoice_line == null ? null : detail.invoice?.document.items.find(item => item.line === row.invoice_line);
    return { row,product,source,check:source ? checkInvoiceModel(source.name,product?.name) : null };
  });
  const unavailable = checks.some(row => !row.product || !ownProducts.some(product => product.id === row.row.from_product_id));
  const modelPending = checks.some(row => row.source && row.row.product_id !== row.row.from_product_id && !invoiceBindingAllowed(row.source.name,row.product,reviews[row.row.item_id]));
  const insufficient = preview.some(row => row.after === null || row.after < 0);
  const allowed = !initial.error && changed && !unavailable && !modelPending && !insufficient && reason.trim().length>=5 && reason.trim().length<=1000 && confirmed;
  return <form className="purchase-correction" aria-label="Corrigir produtos da compra" onSubmit={async event => {
    event.preventDefault(); if (!allowed || busy) return;
    const payload = { p_expected_revision:detail.ticket.products_revision ?? 0,p_items:rows,p_note:reason.trim() };
    const signature = JSON.stringify(payload);
    if (request.current?.signature !== signature) request.current = { signature,id:crypto.randomUUID() };
    await onSubmit({ ...payload,p_request_id:request.current.id });
  }}>
    <header><span>CORREÇÃO DO RECEBIMENTO</span><h3>Transferir para os produtos corretos</h3><p>As quantidades e os valores da compra permanecem iguais. O sistema transfere o estoque e atualiza os vínculos em uma única confirmação.</p></header>
    {initial.error && <p className="admin-error" role="alert">{initial.error}</p>}
    {checks.map(({row,product,source,check}) => {
      const item = detail.items.find(item => item.id === row.item_id)!;
      const changing = row.product_id !== row.from_product_id;
      return <div className="purchase-correction-row" key={row.item_id}><div><small>{source ? "Item " + row.invoice_line + " da nota" : "Produto recebido"}</small><strong>{source?.name ?? item.name}</strong><p>{row.quantity} un. recebidas em <b>{item.name}</b></p></div>
        <label>Produto correto<AdminSelect value={row.product_id} disabled={busy} onChange={event => {
          setRows(previous => previous.map(value => value.item_id === row.item_id ? {...value,product_id:event.target.value} : value));
          setReviews(previous => ({...previous,[row.item_id]:""})); setConfirmed(false);
        }}>{ownProducts.map(product => <option key={product.id} value={product.id}>{product.name} · {product.category}</option>)}</AdminSelect></label>
        {source && changing && check && <div className={"invoice-model-check is-" + check.status} role={check.status === "mismatch" ? "alert" : undefined}><strong>{check.status === "mismatch" ? "Produto diferente da nota" : check.status === "unknown" ? "Conferência manual necessária" : "Descrição correspondente"}</strong><p>{check.message}</p>{check.status === "unknown" && <label className="admin-check"><input type="checkbox" disabled={busy} checked={!!product && reviews[row.item_id] === invoiceReviewKey(source.name,product)} onChange={event => {setReviews(previous => ({...previous,[row.item_id]:event.target.checked ? invoiceReviewKey(source.name,product) : ""}));setConfirmed(false);}}/>Conferi o modelo e a versão deste item.</label>}</div>}
      </div>;
    })}
    {changed && <section className="purchase-correction-preview" aria-label="Prévia da transferência"><h4>Como o estoque vai ficar</h4><div className="admin-table-wrap"><table><thead><tr><th>Produto</th><th>Movimentação</th><th>Atual</th><th>Após corrigir</th></tr></thead><tbody>{preview.map(row => <tr key={row.id}><td>{row.name}</td><td className={row.delta<0 ? "is-out" : "is-in"}>{row.delta>0 ? "+" : ""}{row.delta} un.</td><td>{row.before ?? "—"}</td><td>{row.after ?? "—"}</td></tr>)}</tbody></table></div>{!preview.length && <p>Os vínculos serão trocados entre itens; o saldo total de cada produto permanece igual.</p>}<p>Prévia dos saldos carregados. O banco confere o estoque novamente ao confirmar.</p></section>}
    {insufficient && <p className="admin-error" role="alert">Falta estoque em um produto de origem. Confira vendas ou ajustes feitos depois do recebimento. Nenhuma transferência será feita parcialmente.</p>}
    {unavailable && <p className="admin-error" role="alert">Um produto não está disponível nesta loja. Atualize o protocolo e o catálogo.</p>}
    <label>Motivo da correção<textarea required minLength={5} maxLength={1000} rows={3} disabled={busy} value={reason} placeholder="Ex.: vínculo incorreto na importação; aparelhos conferidos com a nota." onChange={event => {setReason(event.target.value);setConfirmed(false);}}/></label>
    <label className="admin-check"><input type="checkbox" disabled={busy} checked={confirmed} onChange={event => setConfirmed(event.target.checked)}/>Conferi os modelos e os saldos. Esta correção transfere o estoque, sem registrar outra compra ou outro pagamento.</label>
    <p className="ticket-detail-note">Se você já corrigiu esses saldos por movimentações manuais, confira e reconcilie os ajustes antes de transferir novamente. O motivo, seu nome e os vínculos anteriores ficarão no histórico.</p>
    {modelPending && <p className="admin-error" role="alert">Corrija as diferenças com a nota ou conclua as conferências manuais indicadas.</p>}
    <footer><button type="button" className="admin-quiet" disabled={busy} onClick={onCancel}>Cancelar correção</button><button type="submit" disabled={busy || !allowed}>{busy ? "Corrigindo…" : "Confirmar correção e transferir"}</button></footer>
  </form>;
}
