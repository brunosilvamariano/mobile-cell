"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ProductCard } from "@/components/catalog/ProductCard";
import { ProductDetails } from "@/components/catalog/ProductDetails";
import type { ProductGroup } from "@/lib/product-models";
import "./product-live-preview.css";

type Props = { group: ProductGroup; productId: string; uploading?: boolean; selectedColor?: string };
type View = "card" | "details";
type Geometry = { left: number; top: number; width: number; height: number; availableWidth: number; ready: boolean };
const emptyGeometry: Geometry = { left: 0, top: 0, width: 0, height: 0, availableWidth: 0, ready: false };
const noAdd = () => {};

// Draft data enters only through React, never through this static document.
// Portals retain the store context, matching the real catalog and details page.
function frameDocument(view: View, width: number) {
  return `<!doctype html><html lang="pt-BR"><head>
<meta charset="utf-8"><meta name="viewport" content="width=${width},initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Prévia ${view === "card" ? "do card no catálogo" : "da página do produto"}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link id="preview-styles" rel="stylesheet" href="/storefront-preview.css">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap">
<style>html,body{margin:0;padding:0;overflow:hidden;background:#fff}body{min-width:0}</style>
</head><body>${view === "card" ? '<main class="wrap"><div class="products" id="preview-mount"></div></main>' : '<main id="preview-mount"></main>'}</body></html>`;
}

function PreviewFrame({ group, productId, selectedColor, view, desktop = false, uploading = false }: Props & { view: View; desktop?: boolean }) {
  const viewportWidth = view === "card" || desktop ? 1440 : 430;
  const frame = useRef<HTMLIFrameElement>(null), crop = useRef<HTMLDivElement>(null);
  const requestMeasure = useRef<(() => void) | null>(null);
  const [mount, setMount] = useState<HTMLElement | null>(null);
  const [geometry, setGeometry] = useState<Geometry>(emptyGeometry);
  const [frameError, setFrameError] = useState(false);
  const srcDoc = useMemo(() => frameDocument(view, viewportWidth), [view, viewportWidth]);
  const onFrameLoad = useCallback(() => {
    setGeometry(emptyGeometry);
    const document = frame.current?.contentDocument;
    const target = document?.getElementById("preview-mount");
    const stylesheet = document?.getElementById("preview-styles") as HTMLLinkElement | null;
    if (!target || !stylesheet?.sheet) { setFrameError(true); setMount(null); return; }
    setFrameError(false); setMount(target);
  }, []);
  useEffect(() => {
    if (!mount) return;
    const document = mount.ownerDocument;
    let active = true, animationFrame = 0;
    function measure() {
      if (!active || !crop.current) return;
      const content = mount!.querySelector<HTMLElement>(view === "card" ? ".catalog-card" : ".product-page");
      const availableWidth = crop.current.clientWidth;
      if (!content || !availableWidth) return;
      const rect = content.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const next: Geometry = { left: view === "card" ? rect.left : 0, top: view === "card" ? rect.top : 0, width: view === "card" ? rect.width : viewportWidth, height: rect.bottom - (view === "card" ? rect.top : 0), availableWidth, ready: true };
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
  }, [mount, view, viewportWidth]);
  useEffect(() => { requestMeasure.current?.(); }, [group, productId, selectedColor, uploading]);
  const scale = geometry.width ? Math.min(1, geometry.availableWidth / geometry.width) : 1;
  const height = geometry.ready ? Math.ceil(geometry.height * scale) : undefined;
  const frameHeight = geometry.ready ? Math.ceil(geometry.top + geometry.height + 2) : 2400;
  const primaryPhoto = group.variants.find(product => product.id === productId)?.photos[0] || "";
  return <section className={"product-preview-stage is-" + view} aria-label={view === "card" ? "Prévia do card" : "Prévia da página de detalhes"} aria-busy={!geometry.ready || uploading}>
    <div className="product-preview-scroll" tabIndex={view === "details" ? 0 : undefined} role={view === "details" ? "region" : undefined} aria-label={view === "details" ? "Página do produto; role para ver todas as informações" : undefined}>
      <div className="product-preview-crop" ref={crop} style={{ height }}>
        <iframe key={view + ":" + viewportWidth} ref={frame} className="product-preview-frame" title={view === "card" ? "Card real do catálogo, versão desktop" : "Página real do produto, versão " + (desktop ? "desktop" : "celular")} srcDoc={srcDoc} width={viewportWidth} height={frameHeight} scrolling="no" onLoad={onFrameLoad} style={{ width: viewportWidth, height: frameHeight, left: -geometry.left * scale, top: -geometry.top * scale, transform: "scale(" + scale + ")", visibility: geometry.ready ? "visible" : "hidden" }}/>
      </div>
    </div>
    {(!geometry.ready || frameError) && <p className="product-preview-placeholder" role={frameError ? "alert" : "status"}>{frameError ? "Não foi possível carregar a prévia. Atualize a página para tentar novamente." : "Preparando a prévia…"}</p>}
    {mount && group.variants.length > 0 && createPortal(<div style={{ display: "contents" }} onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()} onSubmitCapture={event => { event.preventDefault(); event.stopPropagation(); }}>{view === "card" ? <ProductCard key={group.slug + ":" + productId + ":" + (selectedColor || "") + ":" + primaryPhoto} group={group} initialVariantId={productId} initialColor={selectedColor} preview ready onAdd={noAdd}/> : <ProductDetails key={group.slug + ":" + productId + ":" + (selectedColor || "") + ":" + primaryPhoto} group={group} initialVariant={productId} initialColor={selectedColor} preview ready onAdd={noAdd}/>}</div>, mount)}
  </section>;
}

function ExpandedPreview({ group, productId, selectedColor, uploading, view, onClose }: Props & { view: View; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [desktop, setDesktop] = useState(false);
  useEffect(() => { const node = dialog.current; node?.showModal(); return () => node?.close(); }, []);
  return <dialog ref={dialog} className="product-preview-dialog" aria-labelledby="expanded-preview-title" onCancel={event => { event.preventDefault(); event.stopPropagation(); onClose(); }}>
    <header><div><span>PRÉVIA AO VIVO</span><h3 id="expanded-preview-title">{view === "card" ? "Card do catálogo" : "Página do produto"}</h3></div><button type="button" onClick={onClose} aria-label="Fechar prévia ampliada">Fechar <span aria-hidden="true">×</span></button></header>
    {view === "details" && <div className="product-preview-device-choice" role="group" aria-label="Dispositivo da prévia"><button type="button" aria-pressed={!desktop} onClick={() => setDesktop(false)}>Celular</button><button type="button" aria-pressed={desktop} onClick={() => setDesktop(true)}>Computador</button></div>}
    <div className={"product-preview-expanded-content is-" + view + (desktop ? " is-desktop" : "")}><PreviewFrame key={String(desktop)} group={group} productId={productId} selectedColor={selectedColor} uploading={uploading} view={view} desktop={desktop}/></div>
    <p>Confira fotos, capacidades, cores, descrição e valores. Esta prévia não realiza compras nem altera o cadastro.</p>
  </dialog>;
}

export default function ProductCardPreview({ group, productId, uploading = false, selectedColor }: Props) {
  const [view, setView] = useState<View>("card"), [expanded, setExpanded] = useState(false);
  // Explicit projection prevents private management fields from entering either view.
  const publicGroup = useMemo<ProductGroup>(() => ({
    slug: group.slug, name: group.name, category: group.category,
    variants: group.variants.map(product => ({
      id: product.id, name: product.name, category: product.category,
      photos: product.photos, price: product.price, installment: product.installment,
      months: product.months, warranty: product.warranty, description: product.description,
      colors: product.colors, color_photos: product.color_photos, battery_health: product.battery_health,
    })),
  }), [group]);
  return <aside id="product-section-preview" className="premium-product-preview premium-live-product-preview" aria-label="Prévia do produto no site">
    <header className="product-preview-heading"><h3>Como aparece no site</h3><span>{view === "card" ? "O mesmo card do catálogo" : "A página completa no celular"}</span>{uploading && <small className="product-preview-uploading" role="status">Preparando imagem…</small>}</header>
    <div className="product-preview-view-choice" role="group" aria-label="Tipo de prévia"><button type="button" aria-pressed={view === "card"} onClick={() => setView("card")}>Card do catálogo</button><button type="button" aria-pressed={view === "details"} onClick={() => setView("details")}>Página do produto</button></div>
    <PreviewFrame key={view} group={publicGroup} productId={productId} selectedColor={selectedColor} uploading={uploading} view={view}/>
    <button type="button" className="product-preview-expand" onClick={() => setExpanded(true)}>Ampliar {view === "card" ? "card" : "página"}<span aria-hidden="true">↗</span></button>
    <p className="product-preview-note">{view === "details" && "Role a prévia para conferir a descrição e as especificações. "}Fotos, cores e capacidades podem ser testadas aqui. As alterações só são publicadas ao salvar.</p>
    {expanded && <ExpandedPreview group={publicGroup} productId={productId} selectedColor={selectedColor} uploading={uploading} view={view} onClose={() => setExpanded(false)}/>}
  </aside>;
}
