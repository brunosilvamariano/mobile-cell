"use client";
import Link from "next/link";
import { useState } from "react";
import type { Product } from "@/data/catalog";
import { useStore } from "@/components/store/StoreProvider";
import { money } from "@/lib/format";
import { batteryHealthLabel, colorDescription, colorHex, colorPhotoMap, photosForColor, modelDetails, productColors, startingVariant, currentColor, variantLabel, type ProductGroup } from "@/lib/product-models";
import { ProductPhotos } from "./ProductPhotos";

type Props = {group: ProductGroup; initialVariant?: string; initialColor?: string; onAdd: (product: Product, color: string, quantity: number) => void; ready: boolean; preview?: boolean};
export function ProductDetails({group, initialVariant, initialColor, onAdd, ready, preview = false}: Props) {
  const store = useStore();
  const phone = store.phone;
  const [variantId, setVariantId] = useState(initialVariant || startingVariant(group).id);
  const [color, setColor] = useState(initialColor ? currentColor(group.variants.find(p=>p.id===initialVariant) ?? startingVariant(group),initialColor) : "");
  const [quantity, setQuantity] = useState(1);
  const [error, setError] = useState("");
  const product = group.variants.find(p=>p.id===variantId) ?? startingVariant(group);
  const colors = productColors(product);
  const selectedColor = colors.includes(color) || color === "Sem preferência" ? color : colors[0] || "Sem preferência";
  const info = modelDetails(product);
  const watch = group.category === "Apple Watch";
  const description = product.description?.trim();
  function selectVariant(id: string) { setVariantId(id); setError(""); }
  return <div className="wrap product-page">
    <nav className="product-breadcrumbs" aria-label="Caminho do produto">{preview ? <span>Início</span> : <Link href="/">Início</Link>}<span>/</span>{preview ? <span>Catálogo</span> : <Link href="/#catalogo">Catálogo</Link>}<span>/</span><span aria-current="page">{group.name}</span></nav>
    <div className="product-detail-grid">
      <div className="product-detail-gallery">{photosForColor(product, selectedColor).length ? <ProductPhotos key={product.id + selectedColor} product={{...product, photos:photosForColor(product, selectedColor)}} /> : <div className="product-thumbnail product-detail-empty-photo">Adicione a foto do produto</div>}<p>{!colorPhotoMap(product)[selectedColor] ? "Imagem geral do modelo. Foto da cor escolhida sob consulta." : "Cor selecionada: " + selectedColor + ". Imagens de referência; consulte a disponibilidade."}</p><div className="product-gallery-note"><span>{store.name.toLocaleUpperCase("pt-BR")}</span><strong>Tecnologia para fazer parte da sua vida.</strong></div></div>
      <section className="product-detail-copy" aria-labelledby="product-title">
        <span className="product-eyebrow">{group.category} · {store.name}</span>
        <h1 id="product-title">{group.name}</h1>
        {description ? <section className="product-detail-description" aria-labelledby="product-description-title"><h2 id="product-description-title">Descrição do produto</h2><p>{description}</p></section> : <p className="product-detail-intro">{watch ? "Seu dia com mais movimento, conexão e praticidade. Escolha o tamanho e o acabamento que combinam com você." : "Design que encanta. Desempenho para acompanhar você. Escolha sua capacidade e a cor desejada."}</p>}
        <div className="detail-pricing" aria-live="polite" aria-atomic="true"><small>{variantLabel(product)}</small><strong>{product.price === null ? "Valor sob consulta" : money(product.price)}</strong>{product.price !== null && <span>à vista</span>}{product.installment !== null && <p>ou <b>{product.months}× de {money(product.installment)}</b> {watch ? "sem juros" : "no cartão"}</p>}</div>
        <fieldset className="product-choices"><legend>01. {watch ? "Tamanho da caixa" : "Armazenamento"}</legend><div className="variant-options">{group.variants.map(v=><button type="button" key={v.id} aria-pressed={v.id===product.id} onClick={()=>selectVariant(v.id)}><strong>{variantLabel(v)}</strong><small>{v.price===null?"Consultar":money(v.price)}</small></button>)}</div></fieldset>
        <fieldset className="product-choices"><legend>02. {watch ? "Cor da pulseira" : "Cor desejada"} <span>{selectedColor || "Escolha uma opção"}</span></legend><div className="color-options">{colors.map(c=><button type="button" key={c} aria-pressed={selectedColor===c} onClick={()=>{setColor(c);setError("");}}><i style={{background:colorHex(c, product)}} aria-hidden="true"/>{c}</button>)}<button type="button" aria-pressed={selectedColor==="Sem preferência"} onClick={()=>{setColor("Sem preferência");setError("");}}>Sem preferência</button></div><p className="choice-note">{watch && colorDescription(product, selectedColor) && <>{colorDescription(product, selectedColor)}. </>}Disponibilidade confirmada no atendimento. {watch && "Consulte as opções de pulseira."}</p></fieldset>
        <div className="product-purchase"><div className="detail-quantity-field"><span>Quantidade</span><div className="detail-quantity" role="group" aria-label="Quantidade do produto"><button type="button" aria-label="Diminuir quantidade" disabled={quantity <= 1} onClick={()=>setQuantity(q=>Math.max(1,q-1))}>−</button><output aria-live="polite" aria-label="Quantidade selecionada">{quantity}</output><button type="button" aria-label="Aumentar quantidade" disabled={quantity >= 99} onClick={()=>setQuantity(q=>Math.min(99,q+1))}>+</button></div></div>{product.price!==null ? <button className="red" type="button" disabled={!ready} onClick={()=>{if(preview)return;if(!selectedColor){setError("Escolha a cor desejada ou selecione Sem preferência.");return;}onAdd(product,selectedColor,quantity);setError("");}}>Adicionar ao carrinho <span aria-hidden="true">→</span></button> : phone ? preview ? <button className="red" type="button">Consultar pelo WhatsApp ↗</button> : <a className="red" href={"https://wa.me/"+phone+"?text="+encodeURIComponent("Olá, gostaria de consultar "+product.name+". Cor desejada: "+(selectedColor||"a definir")+". Quantidade: "+quantity)} target="_blank" rel="noreferrer">Consultar pelo WhatsApp ↗</a> : <button className="red" type="button" disabled>WhatsApp indisponível</button>}</div>
        {error && <p className="product-choice-error" role="alert">{error}</p>}
        {batteryHealthLabel(product) && <p className="product-battery" data-measured={product.battery_health != null}>{batteryHealthLabel(product)}</p>}
        <div className="product-purchase-benefits"><span>✓ {product.warranty || "Garantia: consulte as condições"}</span>{phone && <span>✓ Atendimento pelo WhatsApp</span>}<span>✓ Entrega ou retirada combinada</span></div>
      </section>
    </div>
    <section className="product-specs" aria-labelledby="specs-title"><div><span className="product-eyebrow">Conheça os detalhes</span><h2 id="specs-title">Feito para acompanhar<br/>o seu dia.</h2><p>Confira as características do modelo e os detalhes da versão que você selecionou.</p>{info?.source && (preview ? <span className="product-specs-reference">Especificações do fabricante ↗</span> : <a href={info.source} target="_blank" rel="noreferrer">Especificações do fabricante ↗</a>)}</div><dl>{[["Modelo",group.name],["Condição",group.category],...(product.category === "Seminovo" ? [["Saúde da bateria", product.battery_health != null ? product.battery_health + "%" : "Sob consulta"]] : []),[watch ? "Caixa" : "Armazenamento",variantLabel(product)],...(info?.specs||[]),["Garantia",product.warranty||"Consulte as condições no atendimento"]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></section>
    <div className="product-return">{preview ? <span>← Continuar explorando o catálogo</span> : <Link href="/#catalogo">← Continuar explorando o catálogo</Link>}</div>
  </div>;
}
