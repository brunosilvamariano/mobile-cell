"use client";
import PrivacyControls from "@/components/privacy/PrivacyControls";
import Link from "next/link";
import { useStore } from "@/components/store/StoreProvider";
import { GoogleIcon, InstagramIcon } from "@/components/ui/Icons";
import { StoreLogo } from "./StoreLogo";

export function SiteFooter({
  category,
  filter,
}: {
  category: string;
  filter: (value: string) => void;
}) {
  const store = useStore();
  const { directions, instagram, phone, googleReviews } = store;
  const contact = phone ? "https://wa.me/" + phone : instagram || (store.email ? "mailto:" + store.email : "");
  return (
    <footer id="contato">
      {(store.address || directions || instagram) && <div className="wrap footer-banner">
        <div>
          <h2>{store.address ? "Visite a " : "Conheça a "}{store.name}</h2>
          <p>{store.address || "Confira nossos canais de atendimento."}</p>
        </div>
        <div className="footer-banner-actions">
          {directions && <a className="red" href={directions} target="_blank" rel="noreferrer">
            <GoogleIcon /> Como chegar ↗
          </a>}
          {instagram && <a
            className="instagram-link"
            href={instagram}
            target="_blank"
            rel="noreferrer"
          >
            <InstagramIcon /> Instagram
          </a>}
        </div>
      </div>}
      <div className="wrap footer-grid">
        <section className="footer-brand">
          <div className={"footer-logo" + (!store.isLegacy && !store.logoPath ? " store-brand-placeholder" : "")}><StoreLogo /></div>
          <p>{store.isLegacy ? "iPhones lacrados, seminovos e Apple Watch" + (store.city ? " em " + store.city : "") + "." : "Conheça nossos produtos e combine seu atendimento com a equipe."}</p>
        </section>
        <section>
          <h2>Loja</h2>
          <Link href="/">Início</Link>
          <button
            aria-pressed={category === "Lacrado"}
            onClick={() => filter("Lacrado")}
          >
            iPhones lacrados
          </button>
          <button
            aria-pressed={category === "Seminovo"}
            onClick={() => filter("Seminovo")}
          >
            iPhones seminovos
          </button>
          <button
            aria-pressed={category === "Apple Watch"}
            onClick={() => filter("Apple Watch")}
          >
            Apple Watch
          </button>
        </section>
        <section>
          <h2>Atendimento</h2>
          {store.isLegacy && googleReviews ? <Link href="/#help-title">Avaliações</Link> : googleReviews ? <a href={googleReviews} target="_blank" rel="noreferrer">Avaliações no Google ↗</a> : null}
          {instagram && <a
            href={instagram}
            target="_blank"
            rel="noreferrer"
            className="instagram-link"
          >
            <InstagramIcon /> Instagram
          </a>}
          {phone && (
            <a href={"https://wa.me/" + phone} target="_blank" rel="noreferrer">
              WhatsApp ↗
            </a>
          )}
        </section>
        <section>
          <h2>Contato</h2>
          <p>Consulte estoque, pagamento e retirada com a loja.</p>
          {store.hours && <p>{store.hours}</p>}
          {store.email && <a href={"mailto:" + store.email}>{store.email}</a>}
          {contact ? <a
            href={contact}
            target="_blank"
            rel="noreferrer"
          >
            Fale com {store.name} ↗
          </a> : <p>Os canais de atendimento serão informados em breve.</p>}
        </section>
      </div>
      <PrivacyControls />
      <div className="footer-bottom">
        <div className="wrap">
          <span>© {store.name}. Todos os direitos reservados.</span>
          <a
            className="developer-credit"
            href="https://brunomarianosilva.com.br/"
            target="_blank"
            rel="noopener noreferrer"
          >
            <svg
              width="34"
              height="38"
              viewBox="0 0 38 40"
              fill="currentColor"
              aria-hidden="true"
            >
              <path
                fillRule="evenodd"
                d="M3 2h8v14a11 11 0 1 1-8 10.6V2Zm11 21a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z"
              />
              <path d="m30 1 1.8 5.2L37 8l-5.2 1.8L30 15l-1.8-5.2L23 8l5.2-1.8L30 1Z" />
            </svg>
            <span>
              <small>Desenvolvido com ❤️ por</small>
              <strong>Bruno Mariano</strong>
            </span>
          </a>
        </div>
      </div>
    </footer>
  );
}
