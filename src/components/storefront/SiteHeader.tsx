"use client";
import Link from "next/link";
import { instagram, phone } from "@/config/store";
import { Icon } from "@/components/ui/Icons";

function WhatsAppIcon() {
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20.5 11.6a8.5 8.5 0 0 1-12.6 7.5L3 20.5l1.4-4.7a8.5 8.5 0 1 1 16.1-4.2Z" />
      <path d="m8.3 7.5 1.3-.3 1.2 2.6-1.1 1a7.2 7.2 0 0 0 3.5 3.2l1-1.2 2.5 1.2-.3 1.4c-.2 1-1.3 1.5-2.2 1.2a11.2 11.2 0 0 1-7-6.8c-.3-1 .2-2.1 1.1-2.3Z" />
    </svg>
  );
}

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
  const whatsapp = "https://wa.me/" + phone;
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
            <svg width="16" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z" />
              <circle cx="12" cy="10" r="2.5" />
            </svg>
            Loja em Joinville, SC
          </span>
          <a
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
          </a>
        </div>
      </div>
      <header className="wrap masthead store-masthead" id="inicio">
        <Link className="brand" href="/" onNavigate={resetHome}>
          <img
            src="/auria-mobile/logo.svg"
            alt="Áuria Mobile"
            width="224"
            height="80"
          />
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
          <a
            className="mobile-whatsapp"
            href={whatsapp}
            target="_blank"
            rel="noreferrer"
            aria-label="Fale com a Áuria Mobile pelo WhatsApp"
          >
            <WhatsAppIcon />
          </a>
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
          <a
            className="nav-contact"
            href={whatsapp}
            target="_blank"
            rel="noreferrer"
            aria-label="Fale com a Áuria Mobile pelo WhatsApp no (47) 99159-7258"
          >
            <WhatsAppIcon />
            <span className="nav-contact-copy">
              <strong>Fale com a loja</strong>
              <small>(47) 99159-7258</small>
            </span>
          </a>
        </div>
      </nav>
    </>
  );
}
