"use client";
import { useStore } from "@/components/store/StoreProvider";
import AdminSelect from "./AdminSelect";
import AdminDrawerHeader from "./AdminDrawerHeader";
import AdminImageUpload from "./AdminImageUpload";
import AdminIcon from "./AdminIcon";
import { useRef, useState } from "react";
import AdminDialog from "./AdminDialog";
import type { AdminProduct } from "./types";
import { getSupabase } from "@/lib/supabase/browser";
import { mutate } from "./service";
import { money } from "@/lib/format";
import { colorPhotoMap, currentColor, productColors } from "@/lib/product-models";
type Props = {
  product: AdminProduct | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
};
export default function ProductEditor({ product, onClose, onSaved }: Props) {
  const store = useStore();
  const [photos, setPhotos] = useState(product?.photos || []),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [activeSection,setActiveSection]=useState("info");
  const [previewName,setPreviewName]=useState(product?.name||"Seu novo produto");
  const [previewPrice,setPreviewPrice]=useState(product?.price?String(product.price/100):"");
  const id = useRef(product?.id || crypto.randomUUID());
  const [category, setCategory] = useState(product?.category || "Lacrado");
  const [colorNames, setColorNames] = useState(product ? productColors(product).join(", ") : "");
  const [colorPhotos, setColorPhotos] = useState<Record<string, string>>(Object.fromEntries(Object.entries(product?.color_photos || {}).map(([color,photo])=>[product ? currentColor(product,color) : color,photo])));
  const offeredColors = [...new Set(colorNames.split(",").map(color => color.trim()).filter(Boolean))];
  const defaultColorPhotos = product ? colorPhotoMap({...product, color_photos: null}) : {};
  async function upload(file: File, color?: string) {
    setBusy(true);
    setError("");
    try {
      if (
        file.size > 5 * 1024 * 1024 ||
        !["image/jpeg", "image/png", "image/webp"].includes(file.type)
      )
        throw new Error("Use JPG, PNG ou WebP de até 5 MB.");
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
      setBusy(false);
    }
  }
  return <AdminDialog onClose={()=>{if(!busy)onClose();}} labelledBy="edit-title"><div className="admin-modal-inner admin-product-drawer">
    <AdminDrawerHeader titleId="edit-title" title={product?"Editar produto":"Novo produto"} eyebrow="CATÁLOGO" description="Organize as informações, fotos e condições desta versão." busy={busy} onClose={onClose}/>
    <nav className="premium-editor-steps" aria-label="Seções do cadastro">{[["info","01","Informações"],["photos","02","Fotos e cores"],["pricing","03","Preço e publicação"]].map(([id,number,label])=><button type="button" key={id} aria-current={activeSection===id?"location":undefined} onClick={()=>{setActiveSection(id);document.getElementById("product-section-"+id)?.scrollIntoView({behavior:"smooth",block:"start"});}}><span>{number}</span>{label}</button>)}</nav>
        <form className="admin-drawer-form"
          onSubmit={async (event) => {
            event.preventDefault();
            setBusy(true);
            setError("");
            const data = new FormData(event.currentTarget);
            const cents = (key: string) =>
              Math.round(Number(data.get(key)) * 100);
            try {
              await mutate(store.id, "save_product", {
                p_product: {
                  id: id.current,
                  name: String(data.get("name")).trim(),
                  category: data.get("category"),
                  description: data.get("description"),
                  battery_health: category === "Seminovo" && data.get("battery_health") !== "" ? Number(data.get("battery_health")) : null,
                  colors: offeredColors,
                  color_photos: Object.fromEntries(Object.entries(colorPhotos).filter(([color]) => offeredColors.includes(color))),
                  price: data.get("price") ? cents("price") : null,
                  cost: cents("cost"),
                  installment: data.get("installment")
                    ? cents("installment")
                    : null,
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
        <div className="admin-form-grid"><label>Nome e capacidade<input name="name" defaultValue={product?.name} onChange={event=>setPreviewName(event.target.value)} maxLength={160} required placeholder="Ex.: iPhone 13 · 128 GB"/></label><label>Condição<AdminSelect name="category" value={category} onChange={event=>setCategory(event.target.value)}><option>Lacrado</option><option>Seminovo</option><option>Apple Watch</option></AdminSelect></label>
        {category==="Seminovo"&&<label>Saúde da bateria (%)<input name="battery_health" type="number" min="0" max="100" step="1" defaultValue={product?.battery_health??""} placeholder="Ex.: 89"/><small>Informe o percentual verificado no aparelho. Em branco: sob consulta.</small></label>}
        <label>Garantia<input name="warranty" defaultValue={product?.warranty||""} placeholder="Ex.: 3 meses de garantia"/></label></div>
        <label>Descrição<textarea name="description" defaultValue={product?.description} rows={3} placeholder="Estado do aparelho, diferenciais e detalhes importantes."/></label>
      </section>
      <section className="premium-editor-section" id="product-section-photos"><header><span>02</span><div><h3>Fotos e cores</h3><p>Uma apresentação consistente em toda a loja.</p></div></header>
        <label>{category==="Apple Watch"?"Cores das pulseiras":"Cores disponíveis"}<input name="colors" value={colorNames} onChange={event=>setColorNames(event.target.value)} placeholder="Ex.: Preto, Azul, Rosa" maxLength={1200}/><small>Separe os nomes por vírgulas. Cada cor pode ter sua própria foto.</small></label>
        {offeredColors.length>0&&<fieldset className="admin-color-photos"><legend>Foto de cada cor</legend><div className="admin-color-photo-grid">{offeredColors.map(color=>{const photo=colorPhotos[color]||defaultColorPhotos[color];return <section key={color}><div className="admin-color-image">{photo?<img src={photo} alt={"Foto de "+color} width={140} height={100}/>:<span className="admin-color-photo-empty"><AdminIcon name="image"/>Foto da cor</span>}</div><strong>{color}</strong><AdminImageUpload compact label={"Trocar foto de "+color} hint="JPG, PNG ou WebP" disabled={busy} onFile={file=>void upload(file,color)}/>{colorPhotos[color]&&<button type="button" className="admin-quiet" disabled={busy} onClick={()=>setColorPhotos(previous=>Object.fromEntries(Object.entries(previous).filter(([key])=>key!==color)))}>Usar foto padrão</button>}</section>;})}</div></fieldset>}
        <fieldset className="admin-general-photos"><legend>Fotos gerais do modelo</legend><p className="admin-field-note">A foto da cor selecionada também aparece no catálogo, nos detalhes e no carrinho.</p><div className="admin-photo-grid">{photos.map((photo,index)=><div key={photo}><img src={photo} alt={"Foto "+(index+1)}/><button type="button" className="admin-quiet" disabled={busy} onClick={()=>setPhotos(previous=>previous.filter((_,i)=>i!==index))}>Remover</button></div>)}</div><AdminImageUpload label={busy?"Enviando imagem…":"Adicionar foto"} disabled={busy} onFile={file=>void upload(file)}/></fieldset>
      </section>
      <section className="premium-editor-section" id="product-section-pricing"><header><span>03</span><div><h3>Preço e publicação</h3><p>As condições que o cliente encontrará no catálogo.</p></div></header>
        <div className="admin-form-grid"><label>Preço à vista (R$)<input name="price" type="number" min="0.01" step="0.01" inputMode="decimal" defaultValue={product?.price?product.price/100:""} onChange={event=>setPreviewPrice(event.target.value)} placeholder="0,00"/><small>Em branco: valor sob consulta.</small></label><label>Custo por unidade (R$)<input name="cost" type="number" min="0" step="0.01" inputMode="decimal" defaultValue={(product?.cost||0)/100} required/><small>Visível somente para a gestão.</small></label><label>Valor da parcela (R$)<input name="installment" type="number" min="0.01" step="0.01" inputMode="decimal" defaultValue={product?.installment?product.installment/100:""} placeholder="0,00"/></label><label>Número de parcelas<input name="months" type="number" min="1" max="48" defaultValue={product?.months||12} required/></label></div>
        <label className="admin-check admin-publication-choice"><input name="active" type="checkbox" defaultChecked={product?.active??false}/><span><strong>Publicar no catálogo da loja</strong><small>O produto ficará disponível para os clientes.</small></span></label>
        <p className="admin-field-note">O estoque é movimentado pela ação Estoque do catálogo. Salvar o cadastro preserva a quantidade existente.</p>
      </section>
    </div><aside className="premium-product-preview"><span className="premium-overline">PRÉVIA DO PRODUTO</span><div>{photos[0]?<img src={photos[0]} alt="Prévia do produto"/>:<span className="admin-preview-empty"><AdminIcon name="image"/><span>Prévia da foto</span><small>Adicione a imagem principal.</small></span>}</div><small>{category}</small><h3>{previewName||"Nome do produto"}</h3><strong>{previewPrice?money(Math.round(Number(previewPrice)*100)):"Valor sob consulta"}</strong><p>Confira a apresentação antes de publicar.</p></aside></div>
    {error&&<p role="alert" className="admin-error">{error}</p>}<footer className="admin-drawer-actions premium-editor-footer"><button type="button" className="admin-quiet" onClick={onClose} disabled={busy}>Cancelar</button><button disabled={busy}>{busy?"Salvando…":"Salvar produto"}</button></footer>
    </form></div></AdminDialog>;
}
