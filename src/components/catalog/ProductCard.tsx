"use client";
import Link, { useLinkStatus } from "next/link";
import { useEffect, useState } from "react";
import type { Product } from "@/data/catalog";
import { useStore } from "@/components/store/StoreProvider";
import { Icon } from "@/components/ui/Icons";
import { useCart } from "@/components/cart/CartProvider";
import { money } from "@/lib/format";
import { cartKey, changeCartQuantity, batteryHealthLabel, colorDescription, colorHex, colorPhotoMap, photosForColor, productColors, startingVariant, variantLabel, type ProductGroup } from "@/lib/product-models";

function ProductLinkHint({ cover = false }: { cover?: boolean }) {
  const { pending } = useLinkStatus();
  return <ProductLinkHintContent cover={cover} pending={pending} />;
}

function ProductLinkHintContent({ cover = false, pending = false }: { cover?: boolean; pending?: boolean }) {
  return <span className={"product-link-hint" + (cover ? " product-cover-link" : "")} data-pending={pending} role="status">
    {cover && <span className="product-link-arrow" aria-hidden="true">↗</span>}
    <span className="product-link-status">{pending ? "Abrindo detalhes do produto…" : ""}</span>
  </span>;
}

export function ProductCard({ group, animate = false, onAdd, ready, preview = false, initialVariantId, initialColor = "" }: { group: ProductGroup; animate?: boolean; onAdd: (product: Product, color: string, quantity: number) => void; ready: boolean; preview?: boolean; initialVariantId?: string; initialColor?: string }) {
  const { phone } = useStore();
  const [selectedId, setSelectedId] = useState(initialVariantId ?? startingVariant(group).id);
  const product = group.variants.find(p => p.id === selectedId) ?? startingVariant(group);
  const [color, setColor] = useState(initialColor);
  const [error, setError] = useState("");
  const liveCart = useCart();
  const [previewCart, setPreviewCart] = useState<Record<string, number>>({});
  const editedVariant = preview ? group.variants.find(variant => variant.id === initialVariantId) : undefined;
  useEffect(() => {
    // After trying another capacity, a form edit should show the version being edited again.
    if (preview && editedVariant) setSelectedId(editedVariant.id);
  }, [preview, editedVariant]);
  // Preview interactions stay in this component and never persist to the shopper's cart.
  const { cart, setCart } = preview ? { cart: previewCart, setCart: setPreviewCart } : liveCart;
  const href = "/produtos/" + group.slug + "?variante=" + encodeURIComponent(product.id);
  const colors = productColors(product);
  const selectedColor = colors.includes(color) || color === "Sem preferência" ? color : colors.length ? "" : "Sem preferência";
  const photo = photosForColor(product, selectedColor)[0];
  const hasColorPhoto = Boolean(selectedColor && colorPhotoMap(product)[selectedColor]);
  const key = cartKey(product.id, selectedColor);
  const quantity = selectedColor ? cart[key] || 0 : 0;
  const totalForVersion = Object.entries(cart).reduce((sum, [id, amount]) => sum + (id.split("::")[0] === product.id ? amount : 0), 0);
  const detailsHref = href + (selectedColor ? "&cor=" + encodeURIComponent(selectedColor) : "");
  const image = photo ? <img src={photo} alt={group.name + (hasColorPhoto ? " · " + selectedColor : " · imagem de referência do modelo")} width={1200} height={750} loading={preview ? "eager" : "lazy"} /> : <span className="product-photo-empty"><Icon kind="bag" /><span>Adicione a foto do produto</span></span>;
  return (
    <article className="catalog-card" style={animate ? {viewTransitionName: "catalog-" + group.slug} : undefined}>
      {preview ? <div className="product-thumbnail product-cover">
        {image}<ProductLinkHintContent cover />
      </div> : <Link href={detailsHref} className="product-thumbnail product-cover" aria-label={"Ver detalhes de " + group.name + " " + group.category}>
        {image}
        <ProductLinkHint cover />
      </Link>}
      <div className="product-info">
        <div className="product-identity">
          <div className="product-labels"><span className="product-condition" data-condition={group.category}>{group.category}</span><span className="product-specification">{group.variants.length > 1 ? group.variants.length + " opções" : variantLabel(product)}</span></div>
          <h3 title={group.name}>{preview ? <span className="product-title-link">{group.name}<ProductLinkHintContent /></span> : <Link href={detailsHref}>{group.name}<ProductLinkHint /></Link>}</h3>
        </div>
        <div className="card-variants" role="group" aria-label={"Versões de " + group.name}>
          {group.variants.map(variant => {
            const label = variantLabel(variant);
            const parts = label.match(/^(\d+(?:[.,]\d+)?)\s*(.*)$/);
            return <button type="button" key={variant.id} data-variant-label={label} aria-label={label} aria-pressed={variant.id === product.id} onClick={() => setSelectedId(variant.id)}>
              <span className="variant-value">{parts?.[1] || label}</span>
              {parts?.[2] && <span className="variant-unit">{parts[2]}</span>}
            </button>;
          })}
        </div>
        {colors.length > 0 && <fieldset className="card-color-swatches">
          <legend>{group.category === "Apple Watch" ? "Cor da pulseira" : "Cor"} <span>{selectedColor || "Escolha a sua"}</span></legend>
          <div className="card-swatch-options">
            {colors.map(choice => <button type="button" key={choice} title={choice} aria-label={choice} aria-pressed={selectedColor === choice} onClick={() => {setColor(choice); setError("");}}><i aria-hidden="true" style={{background: colorHex(choice, product)}} /></button>)}
          </div>
          <button type="button" className="card-color-any" aria-pressed={selectedColor === "Sem preferência"} onClick={() => {setColor("Sem preferência");setError("");}}>Sem preferência</button>
          {colorDescription(product, selectedColor) && <p className="card-finish-note">{colorDescription(product, selectedColor)}</p>}
        </fieldset>}
        <div className="product-payment" aria-live="polite" aria-atomic="true">
          <div className="product-prices"><strong>{product.price === null ? "Sob consulta" : money(product.price)}</strong>{product.price !== null && <small>à vista</small>}</div>
          {product.installment !== null && <p className="installments"><strong>{product.months}× de {money(product.installment)}</strong><span>{group.category === "Apple Watch" ? "sem juros" : "no cartão"}</span></p>}
        </div>
        {batteryHealthLabel(product) && <span className="product-battery" data-measured={product.battery_health != null}>{batteryHealthLabel(product)}</span>}
        {product.warranty && <span className="product-warranty">✓ {product.warranty}</span>}
        {product.price !== null ? quantity > 0 ? (
          <div className="card-quantity" role="group" aria-label={"Quantidade de " + product.name + " " + selectedColor + " no carrinho"}>
            <button type="button" aria-label={"Diminuir quantidade de " + product.name + " " + selectedColor} onClick={() => setCart(previous => changeCartQuantity(previous, key, -1))}>−</button>
            <span><small>No carrinho</small><strong>{quantity}</strong></span>
            <button type="button" aria-label={"Aumentar quantidade de " + product.name + " " + selectedColor} disabled={totalForVersion >= 99} onClick={() => setCart(previous => changeCartQuantity(previous, key, 1))}>+</button>
          </div>
        ) : <button type="button" className="red product-add" disabled={!ready || totalForVersion >= 99} aria-label={"Adicionar " + group.name + " " + variantLabel(product) + " " + selectedColor + " ao carrinho"} onClick={() => {if (!selectedColor) {setError("Selecione uma cor para adicionar ao carrinho.");return;} if (preview) setPreviewCart(previous => changeCartQuantity(previous, key, 1)); else onAdd(product, selectedColor, 1);setError("");}}><Icon kind="bag" /><span>Adicionar<span className="add-label-extra"> ao carrinho</span></span></button> : phone ? preview ? <button type="button" className="red product-add">Consultar valor ↗</button> : <a className="red product-add" href={"https://wa.me/" + phone + "?text=" + encodeURIComponent("Olá, gostaria de consultar " + product.name + ". Cor desejada: " + (selectedColor || "a definir"))} target="_blank" rel="noreferrer">Consultar valor ↗</a> : <button type="button" className="red product-add" disabled title="WhatsApp da loja ainda não configurado.">WhatsApp indisponível</button>}
        {error && <p className="card-choice-error" role="alert">{error}</p>}
      </div>
    </article>
  );
}
