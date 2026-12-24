"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useStore } from "@/components/store/StoreProvider";
import { normalizePixConfig, PIX_KEY_TYPES, type PixConfig } from "@/lib/pix";
import { mutate } from "../service";
import AdminSelect from "../AdminSelect";
import { loadPixSettings } from "./settings-service";
import "./pix-settings.css";

const emptyConfig: PixConfig = { key_type: "phone", key: "", receiver_name: "", receiver_city: "" };
export default function PixSettings() {
  const store = useStore();
  const [config, setConfig] = useState<PixConfig>(emptyConfig), [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [available, setAvailable] = useState(false);
  const [error, setError] = useState(""), [success, setSuccess] = useState("");
  const revision = useRef(0), submitting = useRef(false);
  const reload = useCallback(async () => {
    const request = ++revision.current; setLoading(true); setError(""); setSuccess("");
    try {
      const data = await loadPixSettings(store.id);
      if (request !== revision.current) return;
      setConfig(data ? { key_type: data.key_type, key: data.key, receiver_name: data.receiver_name, receiver_city: data.receiver_city } : emptyConfig);
      setEnabled(data?.enabled ?? false); setAvailable(true);
    } catch (e) { if (request === revision.current) { setAvailable(false); setError(e instanceof Error ? e.message : "Não foi possível carregar o Pix."); } }
    finally { if (request === revision.current) setLoading(false); }
  }, [store.id]);
  useEffect(() => { void reload(); return () => { revision.current++; }; }, [reload]);
  function update(field: keyof PixConfig, value: string) { setConfig(previous => ({ ...previous, [field]: value })); setSuccess(""); }
  const disabled = busy || loading || !available;
  return <section className="admin-panel pix-settings-panel" aria-labelledby="pix-settings-title">
    <header><div><span className="admin-brand-eyebrow">RECEBIMENTOS</span><h2 id="pix-settings-title">Pix da loja</h2><p>Configure a chave que será usada nos QR Codes dos pedidos desta loja.</p></div></header>
    <form onSubmit={async event => {
      event.preventDefault(); if (disabled || submitting.current) return;
      submitting.current = true; setBusy(true); setError(""); setSuccess("");
      const request = revision.current;
      try {
        const normalized = enabled || config.key.trim() ? normalizePixConfig(config) : emptyConfig;
        await mutate(store.id, "save_pix_settings", { p_config: { ...normalized, enabled } });
        if (request !== revision.current) return;
        setConfig(normalized); setSuccess(enabled ? "Pix configurado. Os QR Codes já podem ser gerados nos pedidos desta loja." : "QR Code Pix desativado nesta loja.");
      } catch (e) { if (request === revision.current) setError(e instanceof Error ? e.message : "Não foi possível salvar o Pix."); }
      finally { submitting.current = false; if (request === revision.current) setBusy(false); }
    }}>
      <label className="admin-check pix-enable-choice"><input type="checkbox" checked={enabled} disabled={disabled} onChange={event => { setEnabled(event.target.checked); setSuccess(""); }}/><span><strong>Disponibilizar QR Code Pix nos pedidos</strong><small>O vendedor confere o recebimento no banco e registra a baixa no painel.</small></span></label>
      <div className="admin-form-grid"><label>Tipo de chave<AdminSelect value={config.key_type} disabled={disabled} onChange={event => update("key_type", event.target.value)}>{PIX_KEY_TYPES.map(type => <option value={type.value} key={type.value}>{type.label}</option>)}</AdminSelect></label><label>Chave Pix<input value={config.key} maxLength={77} autoComplete="off" required={enabled} disabled={disabled} onChange={event => update("key", event.target.value)} placeholder={config.key_type === "phone" ? "+55 com DDD e telefone" : "Chave cadastrada no banco"}/></label></div>
      <div className="admin-form-grid"><label>Nome do recebedor<input value={config.receiver_name} maxLength={60} autoComplete="off" required={enabled} disabled={disabled} onChange={event => update("receiver_name", event.target.value)}/><small>Até 25 caracteres no QR Code, sem acentos.</small></label><label>Cidade do recebedor<input value={config.receiver_city} maxLength={40} autoComplete="off" required={enabled} disabled={disabled} onChange={event => update("receiver_city", event.target.value)}/><small>Até 15 caracteres no QR Code, sem acentos.</small></label></div>
      <p className="pix-settings-note">Use uma chave ativa no banco e confira o recebedor. Essa configuração pertence somente à {store.name}.</p>
      {error && <p role="alert" className="admin-error">{error}</p>}{success && <p role="status" className="admin-brand-success">{success}</p>}
      <div className="admin-brand-save"><button type="submit" disabled={disabled}>{busy ? "Salvando Pix…" : loading ? "Carregando Pix…" : "Salvar Pix"}</button>{!available && !loading && <button type="button" className="admin-quiet" onClick={() => void reload()}>Tentar novamente</button>}</div>
    </form>
  </section>;
}
