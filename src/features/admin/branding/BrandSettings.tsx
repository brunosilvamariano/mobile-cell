"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useStore } from "@/components/store/StoreProvider";
import type { StorefrontSettings } from "../types";
import { getSupabase } from "@/lib/supabase/browser";
import { mutate } from "../service";
import { useBrand } from "./BrandProvider";
import { prepareLogo } from "./prepareLogo";
import AdminIcon from "../AdminIcon";
export default function BrandSettings() {
  const store = useStore(), router = useRouter();
  const { brand, settings: currentSettings, available, loading, reload } = useBrand();
  const [contact, setContact] = useState<StorefrontSettings>(currentSettings);
  useEffect(() => { setContact(currentSettings); }, [currentSettings]);
  const [name, setName] = useState(brand.displayName),
    [file, setFile] = useState<File | null>(null),
    [preview, setPreview] = useState<string | null>(null),
    [original, setOriginal] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [success, setSuccess] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setName(brand.displayName);
  }, [brand.displayName]);
  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <section className="admin-panel admin-brand-settings">
      <header>
        <div>
          <span className="admin-brand-eyebrow">Sua marca, seu sistema</span>
          <h2>Identidade da loja</h2>
          <p>
            Personalize a logo e o nome exibidos no acesso e no menu
            administrativo.
          </p>
        </div>
        <AdminIcon name="branding" />
      </header>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setError("");
          setSuccess("");
          try {
            const client = getSupabase(store.id);
            if (!client)
              throw new Error("Não foi possível conectar. Tente novamente.");
            let logoPath = original ? null : brand.logoPath;
            if (file) {
              const blob = await prepareLogo(file);
              logoPath = store.id + "/logos/" + crypto.randomUUID() + ".webp";
              const { error } = await client.storage
                .from("brand-assets")
                .upload(logoPath, blob, {
                  contentType: "image/webp",
                  upsert: false,
                  cacheControl: "31536000",
                });
              if (error)
                throw new Error(
                  "Não foi possível enviar a logo. Tente novamente.",
                );
            }
            await mutate(store.id, "save_branding", {
              p_display_name: name.trim(),
              p_logo_path: logoPath,
            });
            await mutate(store.id, "save_storefront", { p_settings: { ...contact, phone: contact.phone.replace(/\D/g, "") } });
            await reload();
            router.refresh();
            setFile(null);
            setOriginal(false);
            if (fileInput.current) fileInput.current.value = "";
            setSuccess(
              "Identidade e contatos atualizados. As alterações já aparecem nesta loja.",
            );
          } catch (e) {
            setError(
              e instanceof Error
                ? e.message
                : "Não foi possível salvar a identidade.",
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="admin-brand-upload">
          <div className="admin-brand-preview">
            <img
              src={
                preview ||
                (original ? store.iconUrl : brand.logoUrl)
              }
              alt="Prévia da logo da loja"
            />
          </div>
          <div>
            <strong>Logo da empresa</strong>
            <p>
              Prefira PNG com fundo transparente. Também aceitamos JPG e WebP de
              até 5 MB.
            </p>
            <label className="admin-brand-file">
              <AdminIcon name="upload" />
              {file ? "Trocar imagem" : "Escolher logo"}
              <input
                ref={fileInput}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={!available || busy}
                onChange={(event) => {
                  const next = event.target.files?.[0];
                  if (!next) return;
                  if (
                    !["image/png", "image/jpeg", "image/webp"].includes(
                      next.type,
                    ) ||
                    next.size > 5 * 1024 * 1024
                  ) {
                    setError("Use PNG, JPG ou WebP de até 5 MB.");
                    event.target.value = "";
                    return;
                  }
                  setFile(next);
                  setOriginal(false);
                  setError("");
                  setSuccess("");
                }}
              />
            </label>
            {file && <span className="admin-brand-filename">{file.name}</span>}
            <button
              type="button"
              className="admin-quiet"
              disabled={!available || busy}
              onClick={() => {
                setFile(null);
                setOriginal(true);
                setSuccess("");
                if (fileInput.current) fileInput.current.value = "";
              }}
            >
              {store.isLegacy ? "Usar logo original" : "Usar ícone da loja"}
            </button>
          </div>
        </div>
        <label>
          Nome da loja
          <input
            value={name}
            minLength={2}
            maxLength={60}
            required
            disabled={!available || busy}
            onChange={(event) => {
              setName(event.target.value);
              setSuccess("");
            }}
          />
        </label>
        <div className="premium-editor-section"><header><div><h3>Contatos e informações do site</h3><p>Esses dados aparecem somente no site desta loja.</p></div></header>
          <div className="admin-form-grid">
            <label>WhatsApp<input type="tel" value={contact.phone} maxLength={16} pattern="\+?[0-9]{10,15}" disabled={!available || busy} onChange={event => setContact(previous => ({ ...previous, phone: event.target.value }))} placeholder="Ex.: 5547999999999"/><small>Informe o código do país, DDD e número, sem espaços ou traços.</small></label>
            <label>E-mail de atendimento<input type="email" value={contact.email} maxLength={254} disabled={!available || busy} onChange={event => setContact(previous => ({ ...previous, email: event.target.value }))}/></label>
            <label>Instagram<input type="url" value={contact.instagram} maxLength={2048} disabled={!available || busy} onChange={event => setContact(previous => ({ ...previous, instagram: event.target.value }))} placeholder="https://www.instagram.com/sualoja/"/></label>
            <label>Link de localização<input type="url" value={contact.directions} maxLength={2048} disabled={!available || busy} onChange={event => setContact(previous => ({ ...previous, directions: event.target.value }))} placeholder="https://maps.google.com/..."/></label>
            <label>Link de avaliações no Google<input type="url" value={contact.google_reviews} maxLength={2048} disabled={!available || busy} onChange={event => setContact(previous => ({ ...previous, google_reviews: event.target.value }))}/></label>
            <label>Cidade e estado<input value={contact.city} maxLength={120} disabled={!available || busy} onChange={event => setContact(previous => ({ ...previous, city: event.target.value }))} placeholder="Ex.: Joinville, SC"/></label>
          </div>
          <label>Endereço<input value={contact.address} maxLength={240} disabled={!available || busy} onChange={event => setContact(previous => ({ ...previous, address: event.target.value }))}/></label>
          <label>Horário de atendimento<input value={contact.hours} maxLength={240} disabled={!available || busy} onChange={event => setContact(previous => ({ ...previous, hours: event.target.value }))} placeholder="Ex.: Segunda a sexta, das 9h às 18h"/></label>
        </div>
        <p className="admin-brand-footnote">As alterações de identidade e contato valem para esta loja. Deixe um contato vazio para não exibi-lo. Produtos, estoque e preços são preservados.</p>
        {!loading && !available && (
          <p className="admin-error" role="alert">
            A personalização da identidade ainda precisa ser ativada pelo
            administrador do sistema.
          </p>
        )}
        {error && (
          <p className="admin-error" role="alert">
            {error}
          </p>
        )}
        {success && (
          <p className="admin-brand-success" role="status">
            {success}
          </p>
        )}
        <div className="admin-brand-save">
          <button disabled={busy || loading || !available}>
            {busy ? "Salvando identidade…" : "Salvar identidade"}
          </button>
          <span>
            {loading
              ? "Carregando identidade…"
              : "Exibida no login e no painel"}
          </span>
        </div>
      </form>
    </section>
  );
}
