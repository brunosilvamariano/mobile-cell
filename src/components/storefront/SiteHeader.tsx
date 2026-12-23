"use client";
import Link from "next/link";
import { useStore } from "@/components/store/StoreProvider";
import { StoreLogo } from "./StoreLogo";
import { Icon, WhatsAppIcon } from "@/components/ui/Icons";

export function SiteHeader({
  category,
  query,
  setQuery,
  setCategory,
  filter,
  openCart,
  count,
  scrollCatalog,
  isProductPage = false,
}: {
  category: string;
  query: string;
  setQuery: (value: string) => void;
  setCategory: (value: string) => void;
  filter: (value: string) => void;
  openCart: () => void;
  count: number;
  scrollCatalog: () => void;
  isProductPage?: boolean;
}) {
  const store = useStore();
  const { instagram, phone } = store;
  const whatsapp = "https://wa.me/" + phone;
  const nationalPhone = phone.startsWith("55") ? phone.slice(2) : phone;
  const displayPhone = nationalPhone.length === 11 ? "(" + nationalPhone.slice(0, 2) + ") " + nationalPhone.slice(2, 7) + "-" + nationalPhone.slice(7) : nationalPhone.length === 10 ? "(" + nationalPhone.slice(0, 2) + ") " + nationalPhone.slice(2, 6) + "-" + nationalPhone.slice(6) : "+" + phone;
  function resetHome() {
    if (isProductPage) return;
    setCategory("Todos");
    setQuery("");
    window.scrollTo({ top: 0 });
  }
  return (
    <>
      <div className="top store-top">
        <div className="wrap">
          <span className="top-label">
            {store.city && <svg width="16" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z" />
              <circle cx="12" cy="10" r="2.5" />
            </svg>}
            {store.city ? "Loja em " + store.city : store.name}
          </span>
          {instagram && <a
            href={instagram}
            target="_blank"
            rel="noreferrer"
            className="instagram-link"
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <rect x="3" y="3" width="18" height="18" rx="5" />
              <circle cx="12" cy="12" r="4" />
              <circle cx="17.5" cy="6.5" r=".8" fill="currentColor" stroke="none" />
            </svg>
            <span>Instagram</span>
          </a>}
        </div>
      </div>
      <header className="wrap masthead store-masthead" id="inicio">
        <Link className={"brand" + (!store.isLegacy && !store.logoPath ? " store-brand-placeholder" : "")} href="/" onNavigate={resetHome}>
          <StoreLogo />
        </Link>
        <form
          className="search"
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            scrollCatalog();
          }}
        >
          <input
            aria-label="Buscar produtos"
            placeholder="Busque por produtos ou categorias"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setCategory("Todos");
            }}
          />
          <button type="submit" aria-label="Buscar">
            <Icon kind="search" />
          </button>
        </form>
        <div className="header-actions">
          {phone && <a
            className="mobile-whatsapp"
            href={whatsapp}
            target="_blank"
            rel="noreferrer"
            aria-label={"Fale com " + store.name + " pelo WhatsApp"}
          >
            <WhatsAppIcon />
          </a>}
          <button
            className="cart-button"
            type="button"
            aria-label={"Seu carrinho, " + count + " itens"}
            onClick={openCart}
          >
            <span className="cart-icon">
              <Icon kind="bag" />
              <b>{count}</b>
            </span>
            <span className="cart-label">Seu carrinho</span>
          </button>
        </div>
      </header>
      <nav className="nav store-nav" aria-label="Menu principal">
        <div className="wrap nav-inner">
          <div className="nav-links">
            <Link
              href="/"
              onNavigate={resetHome}
              aria-current={!isProductPage && category === "Todos" ? "page" : undefined}
            >
              Início
            </Link>
            <button
              type="button"
              aria-pressed={category === "Lacrado"}
              onClick={() => filter("Lacrado")}
            >
              iPhones lacrados
            </button>
            <button
              type="button"
              aria-pressed={category === "Seminovo"}
              onClick={() => filter("Seminovo")}
            >
              Seminovos
            </button>
            <button
              type="button"
              aria-pressed={category === "Apple Watch"}
              onClick={() => filter("Apple Watch")}
            >
              Apple Watch
            </button>
          </div>
          {phone && <a
            className="nav-contact"
            href={whatsapp}
            target="_blank"
            rel="noreferrer"
            aria-label={"Fale com " + store.name + " pelo WhatsApp no " + displayPhone}
          >
            <WhatsAppIcon />
            <span className="nav-contact-copy">
              <strong>Fale com a loja</strong>
              <small>{displayPhone}</small>
            </span>
          </a>}
        </div>
      </nav>
    </>
  );
}
