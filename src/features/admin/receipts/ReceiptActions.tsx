"use client";

import { useEffect, useState } from "react";
import { IoLogoWhatsapp } from "react-icons/io5";
import AdminIcon from "../AdminIcon";
import { normalizeReceipt, receiptFilename, type ReceiptData } from "./receipt-data";
import { receiptWhatsAppMessage, whatsappUrl } from "./whatsapp";
import "./receipt.css";

export type { ReceiptData } from "./receipt-data";
export { normalizeReceipt } from "./receipt-data";

async function makeFile(receipt: ReceiptData, voided: boolean): Promise<File> {
  const { buildReceiptPdf } = await import("./receipt-pdf");
  const bytes = await buildReceiptPdf(receipt, { voided });
  return new File([new Uint8Array(bytes)], receiptFilename(receipt, voided), { type: "application/pdf" });
}

export default function ReceiptActions({ receipt, voided = false }: { receipt: ReceiptData; voided?: boolean }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [canShare, setCanShare] = useState(false);
  useEffect(() => {
    try {
      setCanShare(Boolean(typeof navigator.share === "function" && navigator.canShare?.({ files: [new File([""], "recibo.pdf", { type: "application/pdf" })] })));
    } catch { setCanShare(false); }
  }, []);
  const valid = normalizeReceipt(receipt);
  if (!valid) return <p className="receipt-error" role="alert">Não foi possível preparar este recibo. Reabra o pedido para atualizar.</p>;
  const message = receiptWhatsAppMessage(valid, voided), href = whatsappUrl(valid.order.contact, message);
  async function download() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const file = await makeFile(valid!, voided), url = URL.createObjectURL(file), anchor = document.createElement("a");
      anchor.href = url; anchor.download = file.name; document.body.append(anchor); anchor.click(); anchor.remove();
      // The browser needs time to consume the object URL before revocation.
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch { setError("Não foi possível gerar o PDF. Tente novamente."); }
    finally { setBusy(false); }
  }
  async function share() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const file = await makeFile(valid!, voided);
      if (!navigator.share || !navigator.canShare?.({ files: [file] })) throw new Error("unsupported");
      await navigator.share({ files: [file], title: "Recibo " + valid!.receipt_number, text: message });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) setError("O compartilhamento não está disponível agora. Baixe o PDF e anexe na conversa do cliente.");
    } finally { setBusy(false); }
  }
  return <section className="receipt-actions" aria-label={"Recibo " + valid.receipt_number}>
    <div className="receipt-actions-heading"><span>Recibo <strong>{valid.receipt_number}</strong></span>{voided && <small>Estornado</small>}</div>
    <div className="receipt-action-buttons">
      <button type="button" className="admin-quiet receipt-download" disabled={busy} onClick={() => void download()}><AdminIcon name="download"/>{busy ? "Preparando PDF…" : "Baixar recibo PDF"}</button>
      {href && <a className="receipt-whatsapp" href={href} target="_blank" rel="noopener noreferrer" aria-label={"Abrir WhatsApp de " + valid.order.customer + " com o resumo do recibo"}><IoLogoWhatsapp aria-hidden="true"/>WhatsApp do cliente</a>}
      {canShare && <button type="button" className="admin-quiet" disabled={busy} onClick={() => void share()}><AdminIcon name="external"/>Compartilhar PDF</button>}
    </div>
    <p className="receipt-share-note">O WhatsApp abre com o resumo do recibo. Para enviar o arquivo, baixe o PDF e anexe na conversa{canShare ? " ou use Compartilhar PDF" : ""}.</p>
    {!href && <p className="receipt-share-note">Confira o telefone do cliente com DDD para abrir o WhatsApp.</p>}
    {error && <p className="receipt-error" role="alert">{error}</p>}
  </section>;
}
