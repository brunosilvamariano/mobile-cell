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
import { colorPhotoMap, currentColor, groupProducts, modelName, productColors } from "@/lib/product-models";
import ProductCardPreview from "./ProductCardPreview";
import { buildProductPreview, initialPreviewFields, type ProductPreviewFields } from "./product-preview";
import { PRODUCT_TEXT_LIMITS, productTextErrors, validateProductImage } from "@/lib/product-standards";
import { formatMoneyInput, parseMoneyInputCents } from "@/lib/money-input";
import { money } from "@/lib/format";
import { calculateCatalogInstallment, estimateCatalogFee, formatCardFeeInput, parseCardFeeInput, type CardFeePayer } from "./catalog-installment";
import { emptyProductVersion, initialProductVersions, normalizeVersionLabel, productVersionName, serializeProductVersions, storageOptions, watchOptions, type ProductVersionDraft } from "./product-versions";
import "./product-installment.css";
import "./product-versions.css";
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
  const [sharedFields, setSharedFields] = useState(() => ({ ...initialPreviewFields(product), name: product ? modelName(product) : "" }));
  const [versions, setVersions] = useState(() => initialProductVersions(product, catalog, store.id));
  const [activeVersionId, setActiveVersionId] = useState(product?.id ?? versions[0].id);
  const [customVersion, setCustomVersion] = useState("");
  const [versionNotice, setVersionNotice] = useState("");
  const activeVersion = versions.find(row => row.id === activeVersionId && row.selected) ?? versions.find(row => row.selected)!;
  const selectedVersions = versions.filter(row => row.selected);
  const previewFields = { ...sharedFields, price: activeVersion.price, installment: activeVersion.installment, months: activeVersion.months, battery_health: activeVersion.battery_health };
  const installmentMode = activeVersion.installment_mode, cardFee = activeVersion.card_fee_rate, feePayer = activeVersion.card_fee_payer, cost = activeVersion.cost;
  function updateVersion(patch: Partial<ProductVersionDraft>) { setVersions(previous => previous.map(row => row.id === activeVersion.id ? { ...row, ...patch } : row)); }
  const setCardFee = (value: string) => updateVersion({ card_fee_rate: value });
  const setFeePayer = (value: CardFeePayer) => updateVersion({ card_fee_payer: value });
  const setCost = (value: string) => updateVersion({ cost: value });
  const [pendingPhoto, setPendingPhoto] = useState<{ url: string; color?: string } | null>(null);
  const [previewColor, setPreviewColor] = useState("");
  const pendingPhotoUrl = useRef<string | null>(null);
  useEffect(() => () => { if (pendingPhotoUrl.current) URL.revokeObjectURL(pendingPhotoUrl.current); }, []);
  function updateField(name: keyof ProductPreviewFields, value: string) {
    if (["price", "installment", "months", "battery_health"].includes(name)) updateVersion({ [name]: value });
    else setSharedFields(previous => ({ ...previous, [name]: value }));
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
    updateVersion({ installment_mode: mode, ...(mode === "manual" && !activeVersion.manualInitialized ? { installment: calculatedValue, manualInitialized: true } : {}) });
    setError("");
  }
  const id = useRef(product?.id || versions[0].id);
  const [category, setCategory] = useState(product?.category || "Lacrado");
  const [colorNames, setColorNames] = useState(product ? productColors(product).join(", ") : "");
  const [colorPhotos, setColorPhotos] = useState<Record<string, string>>(Object.fromEntries(Object.entries(product?.color_photos || {}).map(([color,photo])=>[product ? currentColor(product,color) : color,photo])));
  const offeredColors = [...new Set(colorNames.split(",").map(color => color.trim()).filter(Boolean))];
  const preview = buildProductPreview({
    id: activeVersion.id, storeId: store.id, category, fields: { ...previewFields, name: productVersionName(sharedFields.name, activeVersion.label), installment: effectiveInstallment },
    photos: pendingPhoto && !pendingPhoto.color ? [...photos, pendingPhoto.url] : photos,
    colors: offeredColors,
    colorPhotos: pendingPhoto?.color ? { ...colorPhotos, [pendingPhoto.color]: pendingPhoto.url } : colorPhotos,
  }, catalog);
  const draftIds = new Set(selectedVersions.map(row => row.id));
  const draftProducts = selectedVersions.map(row => {
    let installment = row.installment;
    if (row.installment_mode === "automatic") {
      try { installment = row.price.trim() ? formatMoneyInput(String(calculateCatalogInstallment(row.price, row.months, row.card_fee_rate, row.card_fee_payer).amount / 100)) : ""; }
      catch { installment = ""; }
    }
    return buildProductPreview({ id: row.id, storeId: store.id, category,
      fields: { ...sharedFields, name: productVersionName(sharedFields.name, row.label), price: row.price, months: row.months, installment, battery_health: row.battery_health },
      photos: pendingPhoto && !pendingPhoto.color ? [...photos, pendingPhoto.url] : photos, colors: offeredColors,
      colorPhotos: pendingPhoto?.color ? { ...colorPhotos, [pendingPhoto.color]: pendingPhoto.url } : colorPhotos,
    }).product;
  });
  const previewGroup = groupProducts([...preview.group.variants.filter(row => !draftIds.has(row.id)), ...draftProducts]).find(group => group.variants.some(row => row.id === activeVersion.id))!;
  const defaultColorPhotos = colorPhotoMap({ ...preview.product, color_photos: null });
  const textErrors = productTextErrors(previewFields);
  function toggleVersion(version: ProductVersionDraft) {
    if (busy || version.selected && selectedVersions.length === 1) return;
    if (!version.selected && selectedVersions.length >= 12) { setError("Selecione até 12 versões por cadastro."); return; }
    setVersions(previous => previous.map(row => row.id === version.id ? { ...row, selected: !row.selected } : row));
    if (!version.selected) setActiveVersionId(version.id);
    else if (activeVersion.id === version.id) setActiveVersionId(selectedVersions.find(row => row.id !== version.id)!.id);
    setError("");
  }
  function addCustomVersion() {
    const label = normalizeVersionLabel(customVersion);
    if (!label || label.length > 24 || label.includes("·")) { setError("Informe uma versão de até 24 caracteres, sem o separador ·."); return; }
    const existing = versions.find(row => normalizeVersionLabel(row.label).toLocaleLowerCase("pt-BR") === label.toLocaleLowerCase("pt-BR"));
    if (existing) { if (!existing.selected) toggleVersion(existing); else setActiveVersionId(existing.id); setCustomVersion(""); return; }
    if (selectedVersions.length >= 12) { setError("Selecione até 12 versões por cadastro."); return; }
    const row = { ...emptyProductVersion(label, activeVersion), selected: true };
    setVersions(previous => [...previous, row]); setActiveVersionId(row.id); setCustomVersion(""); setError("");
  }
  function changeCategory(value: string) {
    setCategory(value);
    const oldWatch = category === "Apple Watch";
    if (oldWatch !== (value === "Apple Watch")) {
      const choices = value === "Apple Watch" ? watchOptions : storageOptions;
      const pristine = !product && selectedVersions.length === 1 && activeVersion.label === (oldWatch ? watchOptions[0] : "128 GB") && versions.every(row => !row.existing && !row.price.trim() && !row.installment.trim() && row.cost === "0,00" && row.months === "12" && !row.battery_health && row.card_fee_rate === "0,00" && row.card_fee_payer === "customer" && row.installment_mode === "automatic" && !row.manualInitialized && !row.active);
      if (pristine) {
        const next = choices.map((label, index) => ({ ...emptyProductVersion(label), selected: index === (value === "Apple Watch" ? 0 : 1) }));
        setVersions(next); setActiveVersionId(next.find(row => row.selected)!.id);
        setVersionNotice("");
      } else {
        setVersions(previous => [...previous, ...choices.filter(label => !previous.some(row => normalizeVersionLabel(row.label) === label)).map(label => emptyProductVersion(label, activeVersion))]);
        setVersionNotice("Seus valores foram mantidos. Revise as capacidades e os tamanhos ao mudar a condição do produto.");
      }
    }
  }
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
    <AdminDrawerHeader titleId="edit-title" title={product?"Editar produto":"Novo produto"} eyebrow="CATÁLOGO" description="Monte o modelo, escolha as versões e acompanhe como ficará na loja." busy={busy} onClose={onClose}/>
    <nav className="premium-editor-steps" aria-label="Seções do cadastro">{[["info","01","Informações"],["photos","02","Fotos e cores"],["pricing","03","Preço e publicação"],["preview","04","Prévia"]].map(([id,number,label])=><button type="button" key={id} aria-current={activeSection===id?"location":undefined} onClick={()=>{setActiveSection(id);document.getElementById("product-section-"+id)?.scrollIntoView({behavior:"smooth",block:"start"});}}><span>{number}</span>{label}</button>)}</nav>
        <form className="admin-drawer-form"
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy) return;
            setBusy(true);
            setError("");
            const data = new FormData(event.currentTarget);
            try {
              const currentDraft: ProductVersionDraft = { ...activeVersion,
                price: String(data.get("price") ?? ""), cost: String(data.get("cost") ?? ""),
                installment: String(data.get("installment") ?? ""), months: String(data.get("months") ?? ""),
                battery_health: String(data.get("battery_health") ?? ""),
                card_fee_rate: String(data.get("card_fee_rate") ?? cardFee), card_fee_payer: String(data.get("card_fee_payer") ?? feePayer) as CardFeePayer,
                active: data.get("active") === "on",
              };
              const payload = serializeProductVersions({
                versions: versions.map(row => row.id === activeVersion.id ? currentDraft : row),
                storeId: store.id, catalog, model: String(data.get("name") ?? ""), category,
                description: String(data.get("description") ?? ""), warranty: String(data.get("warranty") ?? ""), photos, colors: offeredColors, colorPhotos,
              });
              await mutate(store.id, "save_product_versions", { p_products: payload });
              await onSaved();
              onClose();
            } catch (e) {
              const message = e instanceof Error ? e.message : "Não foi possível salvar.";
              const invalid = selectedVersions.find(row => message.startsWith(row.label + ":"));
              if (invalid) setActiveVersionId(invalid.id);
              setError(message);
            } finally {
              setBusy(false);
            }
          }}
        >

    <div className="premium-product-editor"><div>
      <section className="premium-editor-section" id="product-section-info"><header><span>01</span><div><h3>Informações do produto</h3><p>O essencial para identificar esta versão.</p></div></header>
        <div className="admin-form-grid"><label>Nome do modelo<input name="name" value={previewFields.name} onChange={event=>updateField("name",event.target.value)} maxLength={PRODUCT_TEXT_LIMITS.model} aria-describedby="product-name-guidance" aria-invalid={Boolean(previewFields.name && textErrors.name) || undefined} required placeholder="Ex.: iPhone 13 Pro"/><small id="product-name-guidance" className="admin-name-guidance"><span>Digite somente o modelo. Escolha as capacidades abaixo.</span><span>{previewFields.name.length}/{PRODUCT_TEXT_LIMITS.model}</span></small>{previewFields.name && textErrors.name && <small className="admin-standard-error">{textErrors.name}</small>}</label><label>Condição<AdminSelect name="category" value={category} onChange={event=>changeCategory(event.target.value)}><option>Lacrado</option><option>Seminovo</option><option>Apple Watch</option></AdminSelect></label>
        <label>Garantia<input name="warranty" value={previewFields.warranty} onChange={event=>updateField("warranty",event.target.value)} maxLength={PRODUCT_TEXT_LIMITS.warranty} aria-describedby="product-warranty-guidance" aria-invalid={Boolean(textErrors.warranty) || undefined} placeholder="Ex.: 3 meses de garantia"/><small id="product-warranty-guidance" className="admin-name-guidance"><span>Prefira uma frase curta para manter o padrão.</span><span>{previewFields.warranty.length}/{PRODUCT_TEXT_LIMITS.warranty}</span></small>{textErrors.warranty && <small className="admin-standard-error">{textErrors.warranty}</small>}</label></div>
        <fieldset className="product-capacity-picker"><legend>{category==="Apple Watch"?"Tamanhos e versões":"Capacidades deste modelo"}</legend><p>Selecione uma ou várias opções. Cada uma terá seu próprio preço, estoque e condição de pagamento.</p>{versionNotice&&<p role="status" className="product-version-notice">{versionNotice}</p>}<div className="product-capacity-options">{versions.map(row=><button type="button" key={row.id} aria-label={(row.selected?"Desmarcar ":"Selecionar ")+row.label} aria-pressed={row.selected} disabled={busy || row.selected&&selectedVersions.length===1} onClick={()=>toggleVersion(row)}><span>{row.label}</span><small>{row.existing?"Já cadastrada":"Nova versão"}</small><i aria-hidden="true">{row.selected?"✓":"+"}</i></button>)}</div><div className="product-capacity-custom"><input aria-label="Outra capacidade ou versão" value={customVersion} onChange={event=>setCustomVersion(event.target.value)} maxLength={24} placeholder={category==="Apple Watch"?"Ex.: 46 mm GPS + Cellular":"Ex.: 32 GB"} disabled={busy} onKeyDown={event=>{if(event.key==="Enter"){event.preventDefault();addCustomVersion();}}}/><button type="button" disabled={busy||!customVersion.trim()} onClick={addCustomVersion}>Adicionar versão</button></div><small>Fotos, cores, garantia e descrição serão aplicadas somente às versões selecionadas. Cadastros não selecionados permanecem como estão.</small></fieldset>
        <label>Descrição do produto <span className="product-field-destination">Página do produto</span><textarea name="description" value={previewFields.description} onChange={event=>updateField("description",event.target.value)} maxLength={PRODUCT_TEXT_LIMITS.description} aria-describedby="product-description-guidance" aria-invalid={Boolean(textErrors.description) || undefined} rows={4} placeholder="Descreva o estado do aparelho, o que acompanha e os diferenciais. Separe os assuntos em parágrafos."/><small id="product-description-guidance" className="admin-name-guidance"><span>O cliente lê este texto ao abrir o produto. Confira na aba Página do produto da prévia.</span><span>{previewFields.description.length}/{PRODUCT_TEXT_LIMITS.description}</span></small>{textErrors.description && <small className="admin-standard-error">{textErrors.description}</small>}</label>
      </section>
      <section className="premium-editor-section" id="product-section-photos"><header><span>02</span><div><h3>Fotos e cores</h3><p>Uma apresentação consistente em toda a loja.</p></div></header>
        <label>{category==="Apple Watch"?"Cores das pulseiras":"Cores disponíveis"}<input name="colors" value={colorNames} onChange={event=>setColorNames(event.target.value)} placeholder="Ex.: Preto, Azul, Rosa" maxLength={1200}/><small>Separe os nomes por vírgulas. Cada cor pode ter sua própria foto.</small></label>
        {offeredColors.length>0&&<fieldset className="admin-color-photos"><legend>Foto de cada cor</legend><div className="admin-color-photo-grid">{offeredColors.map(color=>{const photo=colorPhotos[color]||defaultColorPhotos[color];return <section key={color}><div className="admin-color-image">{photo?<img src={photo} alt={"Foto de "+color} width={140} height={100}/>:<span className="admin-color-photo-empty"><AdminIcon name="image"/>Foto da cor</span>}</div><strong>{color}</strong><AdminImageUpload compact label={"Trocar foto de "+color} disabled={busy} onFile={file=>void upload(file,color)}/>{colorPhotos[color]&&<button type="button" className="admin-quiet" disabled={busy} onClick={()=>setColorPhotos(previous=>Object.fromEntries(Object.entries(previous).filter(([key])=>key!==color)))}>Usar foto padrão</button>}</section>;})}</div></fieldset>}
        <fieldset className="admin-general-photos"><legend>Fotos gerais do modelo</legend><p className="admin-field-note">A foto principal aparece antes de escolher uma cor. Ao escolher a cor, o cliente vê a foto correspondente.</p><div className="admin-photo-grid">{photos.map((photo,index)=><div key={photo}><img src={photo} alt={"Foto "+(index+1)}/>{index===0?<span className="admin-photo-primary">Principal</span>:<button type="button" className="admin-quiet" disabled={busy} onClick={()=>{setPhotos(previous=>[previous[index],...previous.filter((_,i)=>i!==index)]);setPreviewColor("");}}>Usar como principal</button>}<button type="button" className="admin-quiet" disabled={busy} onClick={()=>setPhotos(previous=>previous.filter((_,i)=>i!==index))}>Remover</button></div>)}</div><AdminImageUpload label={busy?"Enviando imagem…":"Adicionar foto"} disabled={busy} onFile={file=>void upload(file)}/></fieldset>
      </section>
      <section className="premium-editor-section" id="product-section-pricing"><header><span>03</span><div><h3>Preço e publicação</h3><p>As condições que o cliente encontrará no catálogo.</p></div></header>
        <div className="product-version-tabs" role="tablist" aria-label="Versão para configurar">{selectedVersions.map(row=><button type="button" key={row.id} role="tab" id={"version-tab-"+row.id} aria-controls="product-version-pricing" aria-selected={activeVersion.id===row.id} tabIndex={activeVersion.id===row.id?0:-1} disabled={busy} onKeyDown={event=>{if(["ArrowRight","ArrowLeft","Home","End"].includes(event.key)){event.preventDefault();const index=selectedVersions.findIndex(option=>option.id===row.id);const next=event.key==="Home"?0:event.key==="End"?selectedVersions.length-1:(index+(event.key==="ArrowRight"?1:-1)+selectedVersions.length)%selectedVersions.length;setActiveVersionId(selectedVersions[next].id);document.getElementById("version-tab-"+selectedVersions[next].id)?.focus();}}} onClick={()=>setActiveVersionId(row.id)}><strong>{row.label}</strong><small>{row.price.trim()?(()=>{try{return money(parseMoneyInputCents(row.price));}catch{return "Confira o preço";}})():"Sob consulta"}</small><span>{row.active?"Publicada":"Oculta"}</span></button>)}</div>
        <div id="product-version-pricing" role="tabpanel" aria-labelledby={"version-tab-"+activeVersion.id} className="product-version-pricing">
        <div className="product-version-pricing-heading"><div><span>CONFIGURANDO ESTA VERSÃO</span><h4>{activeVersion.label}</h4></div><span>{activeVersion.existing?activeVersion.stock+" un. em estoque":"Nova · estoque inicial 0"}</span></div>
        <div className="admin-form-grid"><label>Preço à vista (R$)<AdminMoneyInput key={activeVersion.id+"-price"} name="price" value={previewFields.price} minCents={1} disabled={busy} onValueChange={value=>updateField("price",value)}/><small>Em branco: valor sob consulta.</small></label><label>Custo por unidade (R$)<AdminMoneyInput key={activeVersion.id+"-cost"} name="cost" value={cost} onValueChange={setCost} required disabled={busy}/><small>Visível somente para a gestão.</small></label>
        {category==="Seminovo"&&<label>Saúde da bateria desta versão (%)<input name="battery_health" type="number" min="0" max="100" step="1" value={previewFields.battery_health} onChange={event=>updateField("battery_health",event.target.value)} placeholder="Ex.: 89"/><small>Percentual verificado para {activeVersion.label}. Em branco: sob consulta.</small></label>}</div>
        <section className="product-installment-editor" aria-labelledby="product-installment-heading">
          <header><h4 id="product-installment-heading">Condição parcelada</h4><div className="product-installment-mode" role="group" aria-label="Cálculo da parcela"><button type="button" aria-pressed={automatic} disabled={busy} onClick={()=>changeInstallmentMode("automatic")}>Automático</button><button type="button" aria-pressed={!automatic} disabled={busy} onClick={()=>changeInstallmentMode("manual")}>Manual</button></div></header>
          <div className="admin-form-grid"><label>Número de parcelas<input name="months" type="number" min="1" max="48" step="1" value={previewFields.months} disabled={busy} onChange={event=>updateField("months",event.target.value)} required/></label><label>Taxa total da maquininha (%)<span className="product-card-fee-input"><input name="card_fee_rate" type="text" inputMode="decimal" autoComplete="off" value={cardFee} placeholder="0,00" maxLength={12} disabled={busy} aria-invalid={Boolean(feeError) || undefined} aria-describedby={feeError ? "product-card-fee-note product-card-fee-error" : "product-card-fee-note"} onChange={event=>{setCardFee(event.target.value);setError("");}} onBlur={()=>{try{setCardFee(formatCardFeeInput(cardFee));}catch{/* Keep invalid input visible for correction. */}}}/><span aria-hidden="true">%</span></span><small id="product-card-fee-note">Use a taxa da operadora para esta quantidade de parcelas.</small>{feeError&&<small id="product-card-fee-error" className="admin-standard-error">{feeError}</small>}</label></div>
          <div className="admin-form-grid product-card-fee-choices"><label>Quem absorve a taxa<AdminSelect name="card_fee_payer" value={feePayer} disabled={busy} onChange={event=>{setFeePayer(event.target.value as CardFeePayer);setError("");}}><option value="customer">Cliente — repassar a taxa</option><option value="store">Loja — absorver a taxa</option></AdminSelect></label><label>Valor da parcela (R$)<AdminMoneyInput key={activeVersion.id+"-"+installmentMode} name="installment" value={effectiveInstallment} minCents={1} readOnly={automatic} disabled={busy} aria-describedby="product-installment-help" onValueChange={value=>{if(!automatic)updateField("installment",value);}}/></label></div>
          <div id="product-installment-help" className="product-installment-help" aria-live="polite">
            <span className="product-installment-summary-title">Resumo do parcelamento · {activeVersion.label}</span>
            {automatic ? automaticInstallment ? <><p><strong>{automaticInstallment.count}× de {money(automaticInstallment.amount)}</strong><span>Total ao cliente: {money(automaticInstallment.total)}</span></p><small>{feePayer === "customer" ? "A taxa é incluída nas parcelas para preservar o preço líquido da loja. " : "A loja absorve a taxa, descontada do recebimento estimado. "}{automaticInstallment.rounding > 0 && "Arredondamento: " + money(automaticInstallment.rounding) + " no total. "}Selecione Manual para ajustar.</small></> : <p className={calculationError ? "admin-standard-error" : undefined}>{calculationError || "Informe o preço à vista e o número de parcelas para calcular."}</p> : <>{manualEstimate&&<p><strong>{manualEstimate.count}× de {money(manualEstimate.amount)}</strong><span>Total ao cliente: {money(manualEstimate.total)}</span></p>}<p>No modo Manual, a taxa não altera a parcela. Ela serve para estimar o líquido da loja.</p></>}
            {estimate && <dl className="product-fee-estimate"><div><dt>Taxa estimada</dt><dd>{money(estimate.fee)}</dd></div><div><dt>Líquido estimado da loja</dt><dd>{money(estimate.net)}</dd></div></dl>}
            {estimate && <small>A taxa, a escolha e o modo de cálculo ficam salvos neste produto. Estimativa pela taxa informada; confira as condições da operadora.</small>}
          </div>
        </section>
        <section className="product-publication-section" aria-labelledby="product-publication-heading"><header><span>VISIBILIDADE NA LOJA</span><h4 id="product-publication-heading">Publicação de {activeVersion.label}</h4></header><label className="admin-check admin-publication-choice"><input name="active" type="checkbox" checked={activeVersion.active} onChange={event=>updateVersion({active:event.target.checked})}/><span><strong>Exibir esta versão no catálogo</strong><small>Ative quando as informações estiverem prontas para os clientes.</small></span></label><p className="admin-field-note">O estoque é movimentado pela ação Estoque do catálogo. Salvar o cadastro preserva a quantidade existente.</p></section>
        </div>
      </section>
    </div><ProductCardPreview group={previewGroup} productId={activeVersion.id} uploading={Boolean(pendingPhoto)} selectedColor={previewColor}/></div>
    {error&&<p role="alert" className="admin-error">{error}</p>}<footer className="admin-drawer-actions premium-editor-footer"><span className="product-versions-save-note">{selectedVersions.length} {selectedVersions.length===1?"versão selecionada":"versões selecionadas"} · salvamento conjunto</span><button type="button" className="admin-quiet" onClick={onClose} disabled={busy}>Cancelar</button><button disabled={busy}>{busy?"Salvando…":selectedVersions.length===1?"Salvar produto":"Salvar "+selectedVersions.length+" versões"}</button></footer>
    </form></div></AdminDialog>;
}
