"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ProductCard } from "@/components/catalog/ProductCard";
import type { ProductGroup } from "@/lib/product-models";

type Props = {
  group: ProductGroup;
  productId: string;
  uploading?: boolean;
  selectedColor?: string;
};

const viewportWidth = 1440;
// Static document only. Draft values enter through React, never through srcDoc HTML.
const frameDocument = `<!doctype html>
<html lang="pt-BR"><head>
<meta charset="utf-8"><meta name="viewport" content="width=1440,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>Prévia do card no catálogo</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link id="preview-styles" rel="stylesheet" href="/storefront-preview.css">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap">
<style>html,body{margin:0;padding:0;overflow:hidden;background:#fff}body{min-width:0}</style>
</head><body><main class="wrap"><div class="products" id="preview-card-mount"></div></main></body></html>`;

type Geometry = { left: number; top: number; width: number; height: number; availableWidth: number; ready: boolean };
const emptyGeometry: Geometry = { left: 0, top: 0, width: 0, height: 0, availableWidth: 0, ready: false };
const noAdd = () => {};

export default function ProductCardPreview({ group, productId, uploading = false, selectedColor }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const crop = useRef<HTMLDivElement>(null);
  const requestMeasure = useRef<(() => void) | null>(null);
  const [mount, setMount] = useState<HTMLElement | null>(null);
  const [geometry, setGeometry] = useState<Geometry>(emptyGeometry);
  const [frameError, setFrameError] = useState(false);

  // AdminProduct may contain cost, stock and private management fields. The card
  // receives only the public catalog shape, even while it is a local draft.
  const publicGroup = useMemo<ProductGroup>(() => ({
    slug: group.slug,
    name: group.name,
    category: group.category,
    variants: group.variants.map(product => ({
      id: product.id,
      name: product.name,
      category: product.category,
      photos: product.photos,
      price: product.price,
      installment: product.installment,
      months: product.months,
      warranty: product.warranty,
      description: product.description,
      colors: product.colors,
      color_photos: product.color_photos,
      battery_health: product.battery_health,
    })),
  }), [group]);

  const onFrameLoad = useCallback(() => {
    setGeometry(emptyGeometry);
    const document = frame.current?.contentDocument;
    const target = document?.getElementById("preview-card-mount");
    const stylesheet = document?.getElementById("preview-styles") as HTMLLinkElement | null;
    if (!target || !stylesheet?.sheet) {
      setFrameError(true);
      setMount(null);
      return;
    }
    setFrameError(false);
    setMount(target);
  }, []);

  useEffect(() => {
    if (!mount) return;
    const document = mount.ownerDocument;
    let active = true;
    let animationFrame = 0;

    function measure() {
      if (!active || !crop.current) return;
      const card = mount!.querySelector<HTMLElement>(".catalog-card");
      const availableWidth = crop.current.clientWidth;
      if (!card || !availableWidth) return;
      const rect = card.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const next: Geometry = { left: rect.left, top: rect.top, width: rect.width, height: rect.height, availableWidth, ready: true };
      setGeometry(previous => previous.ready && Math.abs(previous.left - next.left) < .1 && Math.abs(previous.top - next.top) < .1 && Math.abs(previous.width - next.width) < .1 && Math.abs(previous.height - next.height) < .1 && previous.availableWidth === next.availableWidth ? previous : next);
    }
    function scheduleMeasure() {
      if (!active) return;
      window.cancelAnimationFrame(animationFrame);
      animationFrame = window.requestAnimationFrame(measure);
    }
    const preventSubmit = (event: Event) => { event.preventDefault(); event.stopPropagation(); };
    const preventNavigation = (event: Event) => {
      const target = event.target as Element | null;
      if (target?.closest("a[href]")) { event.preventDefault(); event.stopPropagation(); }
    };
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(scheduleMeasure);
    observer?.observe(mount);
    if (crop.current) observer?.observe(crop.current);
    document.addEventListener("load", scheduleMeasure, true);
    document.addEventListener("error", scheduleMeasure, true);
    document.addEventListener("click", preventNavigation, true);
    document.addEventListener("submit", preventSubmit, true);
    document.fonts?.addEventListener("loadingdone", scheduleMeasure);
    void document.fonts?.ready.then(scheduleMeasure).catch(() => {});
    window.addEventListener("resize", scheduleMeasure);
    requestMeasure.current = scheduleMeasure;
    scheduleMeasure();
    return () => {
      active = false;
      window.cancelAnimationFrame(animationFrame);
      observer?.disconnect();
      document.removeEventListener("load", scheduleMeasure, true);
      document.removeEventListener("error", scheduleMeasure, true);
      document.removeEventListener("click", preventNavigation, true);
      document.removeEventListener("submit", preventSubmit, true);
      document.fonts?.removeEventListener("loadingdone", scheduleMeasure);
      window.removeEventListener("resize", scheduleMeasure);
      if (requestMeasure.current === scheduleMeasure) requestMeasure.current = null;
    };
  }, [mount]);

  useEffect(() => { requestMeasure.current?.(); }, [publicGroup, productId, selectedColor, uploading]);

  const scale = geometry.width ? geometry.availableWidth / geometry.width : 1;
  const height = geometry.ready ? Math.ceil(geometry.height * scale) : undefined;
  const frameHeight = geometry.ready ? Math.ceil(geometry.top + geometry.height + 2) : 1200;
  const primaryPhoto = publicGroup.variants.find(product => product.id === productId)?.photos[0] || "";
  return <aside id="product-section-preview" className="premium-product-preview premium-live-product-preview" aria-label="Prévia do produto no catálogo">
    <header className="product-preview-heading"><h3>Como aparece no site</h3><span>Miniatura proporcional · desktop</span>{uploading && <small className="product-preview-uploading" role="status">Preparando imagem…</small>}</header>
    <section className="product-preview-stage" aria-busy={!geometry.ready || uploading}>
      <div className="product-preview-crop" ref={crop} style={{ height }}>
        <iframe
          ref={frame}
          className="product-preview-frame"
          title="Prévia do card do produto no catálogo, versão desktop"
          srcDoc={frameDocument}
          width={viewportWidth}
          height={frameHeight}
          scrolling="no"
          onLoad={onFrameLoad}
          style={{ width: viewportWidth, height: frameHeight, left: -geometry.left * scale, top: -geometry.top * scale, transform: "scale(" + scale + ")", visibility: geometry.ready ? "visible" : "hidden" }}
        />
      </div>
      {(!geometry.ready || frameError) && <p className="product-preview-placeholder" role={frameError ? "alert" : "status"}>{frameError ? "Não foi possível carregar a prévia. Atualize a página para tentar novamente." : "Preparando a prévia do catálogo…"}</p>}
    </section>
    <p className="product-preview-note">Prévia em tempo real. As alterações só são publicadas ao salvar.</p>
    {mount && publicGroup.variants.length > 0 && createPortal(<div style={{ display: "contents" }} onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()} onSubmitCapture={event => { event.preventDefault(); event.stopPropagation(); }}><ProductCard key={group.slug + ":" + productId + ":" + (selectedColor || "") + ":" + primaryPhoto} group={publicGroup} initialVariantId={productId} initialColor={selectedColor} preview ready onAdd={noAdd} /></div>, mount)}
  </aside>;
}
