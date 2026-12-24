"use client";
import { useEffect, useId, useMemo, useState } from "react";
import { IoCopyOutline, IoDownloadOutline, IoQrCodeOutline } from "react-icons/io5";
import { buildPixPayload, normalizePixConfig, pixTransactionId, type PixConfig } from "@/lib/pix";
import { money } from "@/lib/format";
import "./pix-payment-code.css";

type Props = { config: PixConfig; amount: number; reference: string; label?: string };
export default function PixPaymentCode({ config, amount, reference, label = "Pagamento Pix" }: Props) {
  const id = useId();
  const prepared = useMemo(() => {
    try {
      const normalized = normalizePixConfig(config), txid = pixTransactionId(reference);
      return { config: normalized, txid, payload: buildPixPayload(normalized, amount, txid), error: "" };
    } catch (error) { return { config: null, txid: "", payload: "", error: error instanceof Error ? error.message : "Confira a configuração Pix da loja." }; }
  }, [config, amount, reference]);
  const [image, setImage] = useState({ payload: "", url: "", error: "" });
  const [copied, setCopied] = useState(false), [copyError, setCopyError] = useState("");
  useEffect(() => {
    let alive = true;
    setCopied(false); setCopyError("");
    if (!prepared.payload) return;
    void import("qrcode").then(QRCode => QRCode.toDataURL(prepared.payload, { type: "image/png", errorCorrectionLevel: "M", margin: 4, width: 280, color: { dark: "#171d29ff", light: "#ffffffff" } })).then(url => {
      if (alive) setImage({ payload: prepared.payload, url, error: "" });
    }).catch(() => { if (alive) setImage({ payload: prepared.payload, url: "", error: "Não foi possível preparar a imagem. Use o Pix Copia e Cola abaixo." }); });
    return () => { alive = false; };
  }, [prepared.payload]);
  if (!prepared.config) return <p className="pix-code-error" role="alert">{prepared.error}</p>;
  const currentImage = image.payload === prepared.payload ? image : null;
  async function copy() {
    setCopyError("");
    try { await navigator.clipboard.writeText(prepared.payload); setCopied(true); }
    catch { setCopyError("Selecione o código abaixo e copie para enviar ao cliente."); }
  }
  return <section className="pix-payment-code" aria-label={label}>
    <header><IoQrCodeOutline aria-hidden="true"/><div><h4>{label}</h4><p>Mostre ao cliente para pagar pelo aplicativo do banco.</p></div></header>
    <div className="pix-code-layout">
      <div className="pix-code-image-wrap">{currentImage?.url ? <img className="pix-qr-image" src={currentImage.url} alt={"QR Code Pix de " + money(amount) + " para " + prepared.config.receiver_name} width={280} height={280}/> : <p className="pix-code-loading" role="status">{currentImage?.error || "Preparando QR Code…"}</p>}</div>
      <div className="pix-code-details"><strong className="pix-code-amount">{money(amount)}</strong><dl><div><dt>Recebedor</dt><dd>{prepared.config.receiver_name}</dd></div><div><dt>Chave Pix</dt><dd>{prepared.config.key}</dd></div><div><dt>Referência</dt><dd>{prepared.txid}</dd></div></dl><div className="pix-code-actions"><button type="button" className="admin-quiet" onClick={() => void copy()}><IoCopyOutline aria-hidden="true"/>{copied ? "Código copiado" : "Copiar Pix"}</button>{currentImage?.url && <a href={currentImage.url} download={"pix-" + prepared.txid + ".png"}><IoDownloadOutline aria-hidden="true"/>Baixar QR Code</a>}</div></div>
    </div>
    <label className="pix-code-copy-label" htmlFor={id}>Pix Copia e Cola<textarea id={id} readOnly value={prepared.payload} rows={3} onFocus={event => event.currentTarget.select()} spellCheck={false}/></label>
    {copyError && <p className="pix-code-error" role="status">{copyError}</p>}
    <p className="pix-code-manual-note">Depois de conferir o recebimento no banco, registre a baixa deste pagamento.</p>
  </section>;
}
