import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

// Render the real storefront components; only navigation is inert in this SSR check.
const require = createRequire(import.meta.url), modules = new Map();
function load(filename) {
  if (modules.has(filename)) return modules.get(filename).exports;
  if (filename.endsWith(".json")) return JSON.parse(fs.readFileSync(filename, "utf8"));
  const module = { exports: {} };
  modules.set(filename, module);
  const source = fs.readFileSync(filename, "utf8");
  const code = ts.transpileModule(source, { fileName: filename, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const scopedRequire = name => {
    if (name.endsWith(".css")) return {};
    if (name === "next/link") return { __esModule: true, default: ({ href, onNavigate: _onNavigate, ...props }) => React.createElement("a", { ...props, href: typeof href === "string" ? href : href.pathname }), useLinkStatus: () => ({ pending: false }) };
    if (name === "next/navigation") return { useRouter: () => ({ push() {} }) };
    if (!name.startsWith("@/") && !name.startsWith(".")) return require(name);
    const base = name.startsWith("@/") ? path.resolve("src", name.slice(2)) : path.resolve(path.dirname(filename), name);
    const resolved = [base, base + ".tsx", base + ".ts", base + ".json"].find(file => fs.existsSync(file) && fs.statSync(file).isFile());
    if (!resolved) throw new Error("Cannot resolve " + name);
    return load(resolved);
  };
  new Function("require", "module", "exports", code)(scopedRequire, module, module.exports);
  return module.exports;
}
const { StoreProvider } = load(path.resolve("src/components/store/StoreProvider.tsx"));
const { CartProvider } = load(path.resolve("src/components/cart/CartProvider.tsx"));
const { default: Storefront } = load(path.resolve("src/components/storefront/Storefront.tsx"));
const { ShippingQuote } = load(path.resolve("src/components/cart/ShippingQuote.tsx"));
const store = { id: "store-b", name: "Loja B", slug: "loja-b", domain: "loja-b.example.test", logoPath: null, logoUrl: "/store-generic.svg", iconUrl: "/store-generic.svg", phone: "", instagram: "", directions: "", googleReviews: "", address: "", city: "", hours: "", email: "", isLegacy: false };
function render(config, component) {
  return renderToStaticMarkup(React.createElement(StoreProvider, { store: config }, React.createElement(CartProvider, null, component)));
}
const empty = render(store, React.createElement(Storefront, { products: [] }));
assert.match(empty, /Loja B/);
assert.match(empty, /Nosso catálogo está em preparação/);
assert.doesNotMatch(empty, /Áuria|ÁURIA|Zenato|Alameda|Joinville|5547991597258|auria-mobile/);
assert.doesNotMatch(empty, /129 avaliações|review-reputation|hero-media/, "a new empty catalog has neither legacy recommendations nor legacy testimonials");
assert.equal(empty.includes("/products/"), false);
assert.doesNotMatch(empty, /https:\/\/wa\.me\//, "an unconfigured store never falls back to another WhatsApp");

const configured = { ...store, logoPath: "store-b/logo.svg", logoUrl: "https://assets.example.test/store-b.svg", phone: "5511999991234", instagram: "https://www.instagram.com/loja_b_de_teste/", googleReviews: "https://www.google.com/maps?cid=123", address: "Endereço próprio da loja de teste", city: "Cidade de teste", hours: "Horário próprio de teste", email: "contato@example.test" };
const product = { id: "own-product", name: "Modelo Próprio · 128 GB", category: "Lacrado", description: "Produto do catálogo da própria loja.", photos: ["/products/owned-store-b.webp"], price: 10000, installment: 1000, months: 10, warranty: "Garantia informada pela loja", colors: [] };
const ownCatalog = render(configured, React.createElement(Storefront, { products: [product] }));
assert.match(ownCatalog, /assets\.example\.test\/store-b\.svg/);
assert.match(ownCatalog, /wa\.me\/5511999991234/);
assert.match(ownCatalog, /owned-store-b\.webp/);
assert.match(ownCatalog, /Endereço próprio da loja de teste/);
assert.match(ownCatalog, /Horário próprio de teste/);
assert.match(ownCatalog, /Avaliações no Google/);
assert.doesNotMatch(ownCatalog, /Áuria|ÁURIA|Alameda|Joinville|5547991597258|iphone-16-v2|129 avaliações|review-reputation/, "configured links and owned products do not inherit legacy reputation or contact details");

const arranged = render(configured, React.createElement(ShippingQuote, { items: [], selected: null, onSelect() {} }));
assert.match(arranged, /Combinar com a loja/);
assert.doesNotMatch(arranged, /pc-cep-input|Calcular|Grátis/, "new stores do not expose the legacy shipping quote or promise a free rate");

const legacy = { ...configured, id: "legacy-store", name: "Áuria Mobile", isLegacy: true, logoPath: null, logoUrl: "/auria-mobile/logo.svg", address: "Endereço configurado da Áuria" };
const legacyHtml = render(legacy, React.createElement(Storefront, { products: [product] }));
assert.match(legacyHtml, /Áuria Mobile/);
assert.match(legacyHtml, /auria-mobile\/logo\.svg/);
assert.match(legacyHtml, /129 avaliações|review-reputation/, "legacy testimonials remain exclusive to the legacy store");
const legacyShipping = render(legacy, React.createElement(ShippingQuote, { items: [], selected: null, onSelect() {} }));
assert.match(legacyShipping, /pc-cep-input/);
assert.match(legacyShipping, /Endereço configurado da Áuria/);
console.log("Real storefront SSR identity, empty catalog, review isolation and shipping checks passed.");
