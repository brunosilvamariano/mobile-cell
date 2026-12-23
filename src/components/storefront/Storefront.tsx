"use client";

import { CartDrawer } from "@/components/cart/CartDrawer";
import type { Shipping } from "@/components/cart/ShippingQuote";
import { emptyCustomer, orderMessage, type Customer } from "@/lib/order";
import { SiteHeader } from "@/components/storefront/SiteHeader";
import { Hero } from "@/components/storefront/Hero";
import { SiteFooter } from "./SiteFooter";
import { CustomerReviews } from "./CustomerReviews";

import { flushSync } from "react-dom";
import { useEffect, useRef, useState } from "react";

import { type Product } from "@/data/catalog";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useCart } from "@/components/cart/CartProvider";
import { cartKey, cartProducts, changeCartQuantity, groupProducts } from "@/lib/product-models";
import { ProductDetails } from "@/components/catalog/ProductDetails";
import { useStore } from "@/components/store/StoreProvider";
import { normalize } from "@/lib/format";
import "./store-state.css";

import { ProductCard } from "@/components/catalog/ProductCard";
const categories = ["Todos", "Lacrado", "Seminovo", "Apple Watch"];
type StorefrontProps = { products: Product[]; detailSlug?: string; initialVariant?: string; initialColor?: string; initialQuery?: string; initialCategory?: string };
export default function Storefront(props: StorefrontProps) {
  const store = useStore();
  return <StorefrontContent key={store.id} {...props} />;
}
function StorefrontContent({ products, detailSlug, initialVariant, initialColor, initialQuery = "", initialCategory = "Todos" }: StorefrontProps) {
  const store = useStore();
  const phone = store.phone;
  const router = useRouter();
  const {cart, setCart, loaded} = useCart();
  const groups = groupProducts(products);
  const detailGroup = groups.find(group => group.slug === detailSlug);
  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState(initialCategory);
  const [notice, setNotice] = useState<{ name: string } | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 4500);
    return () => window.clearTimeout(timeout);
  }, [notice]);
  const [shipping, setShipping] = useState<Shipping | null>(null);
  const [customer, setCustomer] = useState<Customer>(emptyCustomer);
  const dialog = useRef<HTMLDialogElement>(null);
  const catalog = useRef<HTMLElement>(null);

  const catalogItems = groups.filter(group =>
    (category === "Todos" || group.category === category) &&
    normalize(group.variants.map(p => p.name + " " + p.category).join(" ")).includes(normalize(query.trim()))
  );
  const lines = cartProducts(products, cart);
  const count = lines.reduce((sum, product) => sum + cart[product.id], 0);
  const offerItems = groups.filter(group => group.category === "Lacrado").slice(0, 3);
  const phonePromo = products.find(product => product.category === "Lacrado") || products.find(product => product.category === "Seminovo");
  const watchPromo = products.find(product => product.category === "Apple Watch");

  function filter(value: string, scroll = true) {
    if (detailSlug) { router.push("/?categoria=" + encodeURIComponent(value) + "#catalogo"); return; }
    const update = () => {
      setCategory(value);
      setQuery("");
    };
    if (
      document.startViewTransition &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      document.startViewTransition(() => flushSync(update));
    } else update();
    if (scroll) catalog.current?.scrollIntoView();
  }
  function changeQuantity(id: string, delta: number) {
    setCart(previous => changeCartQuantity(previous, id, delta));
  }
  function addProduct(product: Product, color: string, quantity: number) {
    const key = cartKey(product.id, color);
    changeQuantity(key, quantity);
    setShipping(null);
    setNotice({ name: product.name + " · " + color });
  }
  const subtotal = lines.reduce(
    (sum, product) => sum + (product.price ?? 0) * cart[product.id],
    0,
  );
  const message = orderMessage(lines, cart, subtotal, shipping, customer, store.name);
  const checkout =
    phone && count
      ? "https://wa.me/" + phone + "?text=" + encodeURIComponent(message)
      : undefined;

  return (
    <>
      <Link className="skip" href={detailSlug ? "/#catalogo" : "#catalogo"}>
        Ir para o catálogo
      </Link>
      <SiteHeader
        category={detailGroup?.category ?? category}
        isProductPage={Boolean(detailGroup)}
        query={query}
        setQuery={setQuery}
        setCategory={setCategory}
        filter={filter}
        openCart={() => dialog.current?.showModal()}
        count={count}
        scrollCatalog={() => detailSlug ? router.push("/?busca=" + encodeURIComponent(query) + "#catalogo") : catalog.current?.scrollIntoView()}
      />
      <main>
        {detailGroup ? <ProductDetails key={detailGroup.slug} group={detailGroup} initialVariant={initialVariant} initialColor={initialColor} onAdd={addProduct} ready={loaded} /> : <>
        {products.length > 0 && <Hero filter={filter} products={products} />}
        {offerItems.length > 0 && <section className="wrap catalog offers" id="ofertas">
          <div className="section-heading">
            <div>
              <h2>iPhones lacrados</h2>
            </div>
            <button className="red" onClick={() => filter("Todos")}>
              Ver catálogo →
            </button>
          </div>
          <div className="products">
            {offerItems.map(group => <ProductCard key={group.slug} group={group} onAdd={addProduct} ready={loaded} />)}
          </div>
        </section>}
        {(phonePromo || watchPromo) && <section className="wrap promos" aria-label="Categorias em destaque">
          {phonePromo && <article>
            <div className="promo-media"><img src={store.isLegacy ? "/products/iphone-16-v2.webp" : phonePromo.photos[0]} alt={store.isLegacy ? "iPhones em diferentes cores" : phonePromo.name} loading="lazy" /></div>
            <div className="promo-copy">
              <h2>Encontre seu próximo celular</h2>
              <p>Compare modelos e opções de armazenamento.</p>
              <button className="red" onClick={() => filter("Lacrado")}>
                Ver celulares →
              </button>
            </div>
          </article>}
          {watchPromo && <article>
            <div className="promo-media"><img
              src={
                watchPromo.photos[0]
              }
              alt="Apple Watch do catálogo"
              loading="lazy"
            /></div>
            <div className="promo-copy">
              <h2>Apple Watch</h2>
              <p>Compare tamanhos e versões do catálogo.</p>
              <button className="red" onClick={() => filter("Apple Watch")}>
                Ver Apple Watch →
              </button>
            </div>
          </article>}
        </section>}
        <section className="wrap catalog" ref={catalog} id="catalogo">
          {!products.length ? <div className="store-empty-state"><span>{store.name}</span><h1>Nosso catálogo está em preparação.</h1><p>Estamos organizando os produtos por aqui. Volte em breve para conhecer as novidades.</p>{phone && <a className="red" href={"https://wa.me/" + phone} target="_blank" rel="noreferrer">Fale com a loja <span aria-hidden="true">↗</span></a>}</div> : <>
          {(query.trim() || category !== "Todos") && (
            <div className="catalog-heading">
              <h2>{query.trim() ? "Resultados da busca" : category}</h2>
            </div>
          )}
          <div
            className="filters collection-tabs"
            aria-label="Categorias do catálogo"
          >
            {categories.map((item) => (
              <button
                key={item}
                aria-pressed={category === item}
                onClick={() => filter(item, false)}
              >
                {item === "Seminovo"
                  ? "Seminovos"
                  : item === "Lacrado"
                    ? "Lacrados"
                    : item}
              </button>
            ))}
          </div>
          {category === "Seminovo" && (
            <p>Até 18× no cartão. Consulte as condições.</p>
          )}
          {category === "Lacrado" && (
            <p>Até 21× no cartão com taxas. Consulte as condições.</p>
          )}
          <div className="products">
            {catalogItems.map(group => <ProductCard key={group.slug} group={group} animate onAdd={addProduct} ready={loaded} />)}
          </div>
          {!catalogItems.length && <p>Nenhum produto encontrado.</p>}
          </>}
        </section>
        <CustomerReviews />
        </>}
      </main>
      <SiteFooter category={category} filter={filter} />
      <div className="cart-notice" role="status">
        {notice && (
          <>
            <span className="cart-notice-icon" aria-hidden="true">
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="m6 12 4 4 8-8" />
              </svg>
            </span>
            <span className="cart-notice-copy">
              <strong>Adicionado ao carrinho</strong>
              <span>{notice.name}</span>
            </span>
            <button
              className="cart-notice-action"
              onClick={() => {
                setNotice(null);
                dialog.current?.showModal();
              }}
            >
              Ver carrinho <span aria-hidden="true">→</span>
            </button>
            <button
              className="cart-notice-close"
              aria-label="Dispensar aviso"
              onClick={() => setNotice(null)}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="m6 6 12 12M18 6 6 18" />
              </svg>
            </button>
          </>
        )}
      </div>
      <CartDrawer
        dialog={dialog}
        cart={cart}
        lines={lines}
        count={count}
        subtotal={subtotal}
        checkout={checkout}
        changeQuantity={changeQuantity}
        removeProduct={(id) =>
          setCart((previous) => ({ ...previous, [id]: 0 }))
        }
        shipping={shipping}
        setShipping={setShipping}
        customer={customer}
        setCustomer={setCustomer}
      />
    </>
  );
}
