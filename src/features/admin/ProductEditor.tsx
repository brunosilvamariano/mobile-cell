"use client";
import { useStore } from "@/components/store/StoreProvider";
import AdminSelect from "./AdminSelect";
import AdminMoneyInput from "./AdminMoneyInput";
import AdminDrawerHeader from "./AdminDrawerHeader";
import AdminImageUpload from "./AdminImageUpload";
import AdminIcon from "./AdminIcon";
import { useEffect, useRef, useState } from "react";
import AdminDialog from "./AdminDialog";
import type { AdminProduct } from "./types";
import { getSupabase } from "@/lib/supabase/browser";
import { mutate } from "./service";
import { colorPhotoMap, currentColor, productColors } from "@/lib/product-models";
import ProductCardPreview from "./ProductCardPreview";
import { buildProductPreview, initialPreviewFields, type ProductPreviewFields } from "./product-preview";
import { PRODUCT_TEXT_LIMITS, productTextErrors, validateProductImage } from "@/lib/product-standards";
import { formatMoneyInput, parseMoneyInputCents } from "@/lib/money-input";
import { money } from "@/lib/format";
import { calculateCatalogInstallment, estimateCatalogFee, formatCardFeeBps, formatCardFeeInput, parseCardFeeInput, type CardFeePayer } from "./catalog-installment";
import "./product-installment.css";
type Props = {
  product: AdminProduct | null;
  catalog?: AdminProduct[];
  onClose: () => void;
  onSaved: () => Promise<void>;
};
export default function ProductEditor({ product, catalog = [], onClose, onSaved }: Props) {
  const store = useStore();
  const [photos, setPhotos] = useState(product?.photos || []),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [activeSection,setActiveSection]=useState("info");
  const [previewFields, setPreviewFields] = useState(() => initialPreviewFields(product));
  const [installmentMode, setInstallmentMode] = useState<"automatic" | "manual">(product?.installment_mode ?? (product ? "manual" : "automatic"));
  const [cardFee, setCardFee] = useState(() => formatCardFeeBps(product?.card_fee_bps ?? 0));
  const [feePayer, setFeePayer] = useState<CardFeePayer>(product?.card_fee_payer ?? (product ? "store" : "customer"));
  const manualInstallmentInitialized = useRef(Boolean(product && product.installment_mode !== "automatic"));
  const [cost, setCost] = useState(() => formatMoneyInput(String((product?.cost ?? 0) / 100)));
  const [pendingPhoto, setPendingPhoto] = useState<{ url: string; color?: string } | null>(null);
  const [previewColor, setPreviewColor] = useState("");
  const pendingPhotoUrl = useRef<string | null>(null);
  useEffect(() => () => { if (pendingPhotoUrl.current) URL.revokeObjectURL(pendingPhotoUrl.current); }, []);
  function updateField(name: keyof ProductPreviewFields, value: string) {
    setPreviewFields(previous => ({ ...previous, [name]: value }));
  }
  let automaticInstallment: ReturnType<typeof calculateCatalogInstallment> | null = null;
  let calculationError = "";
  let feeBps = 0, feeError = "";
  try { feeBps = parseCardFeeInput(cardFee); }
  catch (e) { feeError = e instanceof Error ? e.message : "Confira a taxa da maquininha."; }
  if (previewFields.price.trim()) {
    try { automaticInstallment = calculateCatalogInstallment(previewFields.price, previewFields.months, cardFee, feePayer); }
    catch (e) { calculationError = e instanceof Error ? e.message : "Confira o preço e o número de parcelas."; }
  }
  const automatic = installmentMode === "automatic";
  const calculatedValue = automaticInstallment ? formatMoneyInput(String(automaticInstallment.amount / 100)) : "";
  const effectiveInstallment = automatic ? calculatedValue : previewFields.installment;
  let manualEstimate: { amount: number; count: number; total: number; fee: number; net: number } | null = null;
  if (!automatic && effectiveInstallment.trim() && !feeError && /^\d+$/.test(previewFields.months.trim())) {
    try {
      const count = Number(previewFields.months);
      if (Number.isInteger(count) && count >= 1 && count <= 48) {
        const amount = parseMoneyInputCents(effectiveInstallment), total = amount * count;
        if (amount > 0) manualEstimate = { amount, count, total, ...estimateCatalogFee(total, feeBps) };
      }
    } catch { /* Invalid draft values are validated before saving. */ }
  }
  const estimate = automatic ? automaticInstallment : manualEstimate;
  function changeInstallmentMode(mode: "automatic" | "manual") {
    if (mode === "manual" && !manualInstallmentInitialized.current) {
      updateField("installment", calculatedValue);
      manualInstallmentInitialized.current = true;
    }
    setInstallmentMode(mode); setError("");
  }
  const id = useRef(product?.id || crypto.randomUUID());
  const [category, setCategory] = useState(product?.category || "Lacrado");
  const [colorNames, setColorNames] = useState(product ? productColors(product).join(", ") : "");
  const [colorPhotos, setColorPhotos] = useState<Record<string, string>>(Object.fromEntries(Object.entries(product?.color_photos || {}).map(([color,photo])=>[product ? currentColor(product,color) : color,photo])));
  const offeredColors = [...new Set(colorNames.split(",").map(color => color.trim()).filter(Boolean))];
  const preview = buildProductPreview({
    id: id.current, storeId: store.id, category, fields: { ...previewFields, installment: effectiveInstallment },
    photos: pendingPhoto && !pendingPhoto.color ? [...photos, pendingPhoto.url] : photos,
    colors: offeredColors,
    colorPhotos: pendingPhoto?.color ? { ...colorPhotos, [pendingPhoto.color]: pendingPhoto.url } : colorPhotos,
  }, catalog);
  const defaultColorPhotos = colorPhotoMap({ ...preview.product, color_photos: null });
  const textErrors = productTextErrors(previewFields);
  async function upload(file: File, color?: string) {
    setBusy(true);
    setError("");
    try {
      await validateProductImage(file);
      const temporaryUrl = URL.createObjectURL(file);
      pendingPhotoUrl.current = temporaryUrl;
      setPendingPhoto({ url: temporaryUrl, color });
      setPreviewColor(color || "");
      const client = getSupabase(store.id);
      if (!client) throw new Error("Banco não configurado.");
      const extension = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
      }[file.type];
      const path = store.id + "/" + id.current + "/" + crypto.randomUUID() + "." + extension;
      const { error } = await client.storage
        .from("product-images")
        .upload(path, file, { contentType: file.type, upsert: false });
      if (error) throw error;
      const url = client.storage.from("product-images").getPublicUrl(path).data.publicUrl;
      if (color) setColorPhotos(previous => ({...previous, [color]: url}));
      else setPhotos(previous => [...previous, url]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha no upload.");
    } finally {
      if (pendingPhotoUrl.current) URL.revokeObjectURL(pendingPhotoUrl.current);
      pendingPhotoUrl.current = null;
      setPendingPhoto(null);
      setBusy(false);
    }
  }
  return <AdminDialog onClose={()=>{if(!busy)onClose();}} labelledBy="edit-title"><div className="admin-modal-inner admin-product-drawer">
    <AdminDrawerHeader titleId="edit-title" title={product?"Editar produto":"Novo produto"} eyebrow="CATÁLOGO" description="Organize as informações, fotos e condições desta versão." busy={busy} onClose={onClose}/>
    <nav className="premium-editor-steps" aria-label="Seções do cadastro">{[["info","01","Informações"],["photos","02","Fotos e cores"],["pricing","03","Preço e publicação"],["preview","04","Prévia"]].map(([id,number,label])=><button type="button" key={id} aria-current={activeSection===id?"location":undefined} onClick={()=>{setActiveSection(id);document.getElementById("product-section-"+id)?.scrollIntoView({behavior:"smooth",block:"start"});}}><span>{number}</span>{label}</button>)}</nav>
        <form className="admin-drawer-form"
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy) return;
            setBusy(true);
            setError("");
            const data = new FormData(event.currentTarget);
            const cents = (key: string, allowZero = false) => {
              const amount = parseMoneyInputCents(String(data.get(key) ?? ""));
              if (!allowZero && amount < 1) throw new Error("Informe um valor maior que zero ou deixe o preço em branco para consulta.");
              return amount;
            };
            try {
              const invalidText = Object.values(productTextErrors({ name: String(data.get("name") ?? ""), warranty: String(data.get("warranty") ?? ""), description: String(data.get("description") ?? "") }))[0];
              if (invalidText) throw new Error(invalidText);
              const rawPrice = String(data.get("price") ?? "").trim();
              const rawInstallment = String(data.get("installment") ?? "").trim();
              const rawFee = String(data.get("card_fee_rate") ?? cardFee);
              const savedFeeBps = parseCardFeeInput(rawFee);
              const savedFeePayer = String(data.get("card_fee_payer") ?? feePayer);
              if (savedFeePayer !== "customer" && savedFeePayer !== "store") throw new Error("Escolha quem absorve a taxa da maquininha.");
              const installment = automatic
                ? rawPrice ? calculateCatalogInstallment(rawPrice, String(data.get("months") ?? ""), rawFee, savedFeePayer).amount : null
                : rawInstallment ? cents("installment") : null;
              await mutate(store.id, "save_product", {
                p_product: {
                  id: id.current,
                  name: String(data.get("name")).trim(),
                  category: data.get("category"),
                  description: data.get("description"),
                  battery_health: category === "Seminovo" && data.get("battery_health") !== "" ? Number(data.get("battery_health")) : null,
                  colors: offeredColors,
                  color_photos: Object.fromEntries(Object.entries(colorPhotos).filter(([color]) => offeredColors.includes(color))),
                  price: rawPrice ? cents("price") : null,
                  cost: cents("cost", true),
                  installment,
                  card_fee_bps: savedFeeBps,
                  card_fee_payer: savedFeePayer,
                  installment_mode: installmentMode,
                  months: Number(data.get("months")),
                  warranty: data.get("warranty") || null,
                  active: data.get("active") === "on",
                  photos,
                },
              });
              await onSaved();
              onClose();
            } catch (e) {
              setError(
                e instanceof Error ? e.message : "Não foi possível salvar.",
              );
            } finally {
              setBusy(false);
            }
          }}
        >

    <div className="premium-product-editor"><div>
      <section className="premium-editor-section" id="product-section-info"><header><span>01</span><div><h3>Informações do produto</h3><p>O essencial para identificar esta versão.</p></div></header>
        <div className="admin-form-grid"><label>Nome e capacidade<input name="name" value={previewFields.name} onChange={event=>updateField("name",event.target.value)} maxLength={PRODUCT_TEXT_LIMITS.name} aria-describedby="product-name-guidance" aria-invalid={Boolean(previewFields.name && textErrors.name) || undefined} required placeholder="Ex.: iPhone 13 · 128 GB"/><small id="product-name-guidance" className="admin-name-guidance"><span>Use Modelo · capacidade. Até {PRODUCT_TEXT_LIMITS.model} caracteres no modelo e {PRODUCT_TEXT_LIMITS.name} no total. O card mantém até duas linhas.</span><span>{previewFields.name.length}/{PRODUCT_TEXT_LIMITS.name}</span></small>{previewFields.name && textErrors.name && <small className="admin-standard-error">{textErrors.name}</small>}</label><label>Condição<AdminSelect name="category" value={category} onChange={event=>setCategory(event.target.value)}><option>Lacrado</option><option>Seminovo</option><option>Apple Watch</option></AdminSelect></label>
        {category==="Seminovo"&&<label>Saúde da bateria (%)<input name="battery_health" type="number" min="0" max="100" step="1" value={previewFields.battery_health} onChange={event=>updateField("battery_health",event.target.value)} placeholder="Ex.: 89"/><small>Informe o percentual verificado no aparelho. Em branco: sob consulta.</small></label>}
        <label>Garantia<input name="warranty" value={previewFields.warranty} onChange={event=>updateField("warranty",event.target.value)} maxLength={PRODUCT_TEXT_LIMITS.warranty} aria-describedby="product-warranty-guidance" aria-invalid={Boolean(textErrors.warranty) || undefined} placeholder="Ex.: 3 meses de garantia"/><small id="product-warranty-guidance" className="admin-name-guidance"><span>Prefira uma frase curta para manter o padrão.</span><span>{previewFields.warranty.length}/{PRODUCT_TEXT_LIMITS.warranty}</span></small>{textErrors.warranty && <small className="admin-standard-error">{textErrors.warranty}</small>}</label></div>
        <label>Descrição<textarea name="description" value={previewFields.description} onChange={event=>updateField("description",event.target.value)} maxLength={PRODUCT_TEXT_LIMITS.description} aria-describedby="product-description-guidance" aria-invalid={Boolean(textErrors.description) || undefined} rows={3} placeholder="Estado do aparelho, diferenciais e detalhes importantes."/><small id="product-description-guidance" className="admin-name-guidance"><span>Exibida na página de detalhes do produto.</span><span>{previewFields.description.length}/{PRODUCT_TEXT_LIMITS.description}</span></small>{textErrors.description && <small className="admin-standard-error">{textErrors.description}</small>}</label>
      </section>
      <section className="premium-editor-section" id="product-section-photos"><header><span>02</span><div><h3>Fotos e cores</h3><p>Uma apresentação consistente em toda a loja.</p></div></header>
        <label>{category==="Apple Watch"?"Cores das pulseiras":"Cores disponíveis"}<input name="colors" value={colorNames} onChange={event=>setColorNames(event.target.value)} placeholder="Ex.: Preto, Azul, Rosa" maxLength={1200}/><small>Separe os nomes por vírgulas. Cada cor pode ter sua própria foto.</small></label>
        {offeredColors.length>0&&<fieldset className="admin-color-photos"><legend>Foto de cada cor</legend><div className="admin-color-photo-grid">{offeredColors.map(color=>{const photo=colorPhotos[color]||defaultColorPhotos[color];return <section key={color}><div className="admin-color-image">{photo?<img src={photo} alt={"Foto de "+color} width={140} height={100}/>:<span className="admin-color-photo-empty"><AdminIcon name="image"/>Foto da cor</span>}</div><strong>{color}</strong><AdminImageUpload compact label={"Trocar foto de "+color} disabled={busy} onFile={file=>void upload(file,color)}/>{colorPhotos[color]&&<button type="button" className="admin-quiet" disabled={busy} onClick={()=>setColorPhotos(previous=>Object.fromEntries(Object.entries(previous).filter(([key])=>key!==color)))}>Usar foto padrão</button>}</section>;})}</div></fieldset>}
        <fieldset className="admin-general-photos"><legend>Fotos gerais do modelo</legend><p className="admin-field-note">A foto principal aparece antes de escolher uma cor. Ao escolher a cor, o cliente vê a foto correspondente.</p><div className="admin-photo-grid">{photos.map((photo,index)=><div key={photo}><img src={photo} alt={"Foto "+(index+1)}/>{index===0?<span className="admin-photo-primary">Principal</span>:<button type="button" className="admin-quiet" disabled={busy} onClick={()=>{setPhotos(previous=>[previous[index],...previous.filter((_,i)=>i!==index)]);setPreviewColor("");}}>Usar como principal</button>}<button type="button" className="admin-quiet" disabled={busy} onClick={()=>setPhotos(previous=>previous.filter((_,i)=>i!==index))}>Remover</button></div>)}</div><AdminImageUpload label={busy?"Enviando imagem…":"Adicionar foto"} disabled={busy} onFile={file=>void upload(file)}/></fieldset>
      </section>
      <section className="premium-editor-section" id="product-section-pricing"><header><span>03</span><div><h3>Preço e publicação</h3><p>As condições que o cliente encontrará no catálogo.</p></div></header>
        <div className="admin-form-grid"><label>Preço à vista (R$)<AdminMoneyInput name="price" value={previewFields.price} minCents={1} disabled={busy} onValueChange={value=>updateField("price",value)}/><small>Em branco: valor sob consulta.</small></label><label>Custo por unidade (R$)<AdminMoneyInput name="cost" value={cost} onValueChange={setCost} required disabled={busy}/><small>Visível somente para a gestão.</small></label></div>
        <section className="product-installment-editor" aria-labelledby="product-installment-heading">
          <header><h4 id="product-installment-heading">Condição parcelada</h4><div className="product-installment-mode" role="group" aria-label="Cálculo da parcela"><button type="button" aria-pressed={automatic} disabled={busy} onClick={()=>changeInstallmentMode("automatic")}>Automático</button><button type="button" aria-pressed={!automatic} disabled={busy} onClick={()=>changeInstallmentMode("manual")}>Manual</button></div></header>
          <div className="admin-form-grid"><label>Número de parcelas<input name="months" type="number" min="1" max="48" step="1" value={previewFields.months} disabled={busy} onChange={event=>updateField("months",event.target.value)} required/></label><label>Taxa total da maquininha (%)<span className="product-card-fee-input"><input name="card_fee_rate" type="text" inputMode="decimal" autoComplete="off" value={cardFee} placeholder="0,00" maxLength={12} disabled={busy} aria-invalid={Boolean(feeError) || undefined} aria-describedby={feeError ? "product-card-fee-note product-card-fee-error" : "product-card-fee-note"} onChange={event=>{setCardFee(event.target.value);setError("");}} onBlur={()=>{try{setCardFee(formatCardFeeInput(cardFee));}catch{/* Keep invalid input visible for correction. */}}}/><span aria-hidden="true">%</span></span><small id="product-card-fee-note">Use a taxa da operadora para esta quantidade de parcelas.</small>{feeError&&<small id="product-card-fee-error" className="admin-standard-error">{feeError}</small>}</label></div>
          <div className="admin-form-grid product-card-fee-choices"><label>Quem absorve a taxa<AdminSelect name="card_fee_payer" value={feePayer} disabled={busy} onChange={event=>{setFeePayer(event.target.value as CardFeePayer);setError("");}}><option value="customer">Cliente — repassar a taxa</option><option value="store">Loja — absorver a taxa</option></AdminSelect></label><label>Valor da parcela (R$)<AdminMoneyInput key={installmentMode} name="installment" value={effectiveInstallment} minCents={1} readOnly={automatic} disabled={busy} aria-describedby="product-installment-help" onValueChange={value=>{if(!automatic)updateField("installment",value);}}/></label></div>
          <div id="product-installment-help" className="product-installment-help" aria-live="polite">
            {automatic ? automaticInstallment ? <><p><strong>{automaticInstallment.count}× de {money(automaticInstallment.amount)}</strong><span>Total ao cliente: {money(automaticInstallment.total)}</span></p><small>{feePayer === "customer" ? "A taxa é incluída nas parcelas para preservar o preço líquido da loja. " : "A loja absorve a taxa, descontada do recebimento estimado. "}{automaticInstallment.rounding > 0 && "Arredondamento: " + money(automaticInstallment.rounding) + " no total. "}Selecione Manual para ajustar.</small></> : <p className={calculationError ? "admin-standard-error" : undefined}>{calculationError || "Informe o preço à vista e o número de parcelas para calcular."}</p> : <>{manualEstimate&&<p><strong>{manualEstimate.count}× de {money(manualEstimate.amount)}</strong><span>Total ao cliente: {money(manualEstimate.total)}</span></p>}<p>No modo Manual, a taxa não altera a parcela. Ela serve para estimar o líquido da loja.</p></>}
            {estimate && <dl className="product-fee-estimate"><div><dt>Taxa estimada</dt><dd>{money(estimate.fee)}</dd></div><div><dt>Líquido estimado da loja</dt><dd>{money(estimate.net)}</dd></div></dl>}
            {estimate && <small>A taxa, a escolha e o modo de cálculo ficam salvos neste produto. Estimativa pela taxa informada; confira as condições da operadora.</small>}
          </div>
        </section>
        <label className="admin-check admin-publication-choice"><input name="active" type="checkbox" defaultChecked={product?.active??false}/><span><strong>Publicar no catálogo da loja</strong><small>O produto ficará disponível para os clientes.</small></span></label>
        <p className="admin-field-note">O estoque é movimentado pela ação Estoque do catálogo. Salvar o cadastro preserva a quantidade existente.</p>
      </section>
    </div><ProductCardPreview group={preview.group} productId={id.current} uploading={Boolean(pendingPhoto)} selectedColor={previewColor}/></div>
    {error&&<p role="alert" className="admin-error">{error}</p>}<footer className="admin-drawer-actions premium-editor-footer"><button type="button" className="admin-quiet" onClick={onClose} disabled={busy}>Cancelar</button><button disabled={busy}>{busy?"Salvando…":"Salvar produto"}</button></footer>
    </form></div></AdminDialog>;
}
