"use client";
import { useEffect, useRef, useState, type RefObject } from "react";
import type { Product } from "@/data/catalog";
import { useStore } from "@/components/store/StoreProvider";
import { money } from "@/lib/format";
import { Icon, WhatsAppIcon } from "@/components/ui/Icons";
import { ShippingQuote, type Shipping } from "@/components/cart/ShippingQuote";
import { CheckoutForm } from "@/components/cart/CheckoutForm";
import { addressLines, type Customer } from "@/lib/order";
import { shippingItems } from "@/lib/product-models";
import "@/styles/cart-drawer.css";

type Props = {
  dialog: RefObject<HTMLDialogElement | null>;
  cart: Record<string, number>;
  lines: Product[];
  count: number;
  subtotal: number;
  checkout: string | undefined;
  changeQuantity: (id: string, delta: number) => void;
  removeProduct: (id: string) => void;
  shipping: Shipping | null;
  setShipping: (shipping: Shipping | null) => void;
  customer: Customer;
  setCustomer: (customer: Customer) => void;
};

type Step = "cart" | "dados" | "revisao";
const steps: { id: Step; label: string }[] = [
  { id: "cart", label: "Carrinho" },
  { id: "dados", label: "Seus dados" },
  { id: "revisao", label: "Revisão" },
];
function Arrow() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      aria-hidden="true"
    >
      <path d="M5 12h14m-6-6 6 6-6 6" />
    </svg>
  );
}
export function CartDrawer({
  dialog,
  cart,
  lines,
  count,
  subtotal,
  checkout,
  changeQuantity,
  removeProduct,
  shipping,
  setShipping,
  customer,
  setCustomer,
}: Props) {
  const store = useStore();
  const phone = store.phone;
  const close = () => dialog.current?.close();
  const [step, setStep] = useState<Step>("cart");
  const [needShipping, setNeedShipping] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const delivery = Boolean(shipping?.cep);

  useEffect(() => {
    if (!count) setStep("cart");
  }, [count]);
  useEffect(() => {
    if (shipping) setNeedShipping(false);
    else if (step !== "cart") setStep("cart");
  }, [shipping]);
  useEffect(() => {
    body.current?.scrollTo({ top: 0 });
  }, [step]);

  function next() {
    if (!phone) return;
    if (!shipping) {
      setNeedShipping(true);
      const shippingField = document.getElementById("pc-cep-input") || dialog.current?.querySelector<HTMLInputElement>('input[name="pc-shipping"]');
      shippingField?.scrollIntoView({ block: "center", behavior: "smooth" });
      shippingField?.focus({ preventScroll: true });
      return;
    }
    setStep("dados");
  }
  return (
    <dialog
      ref={dialog}
      className="drawer premium-cart"
      aria-labelledby="cart-title"
      aria-describedby="cart-description"
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="drawer-content">
        <header className="pc-header">
          <div className="pc-brand">
            <span>
              <Icon kind="bag" />
            </span>
            <div>
              <small>{store.name.toLocaleUpperCase("pt-BR")}</small>
              <p>Sua próxima escolha começa aqui</p>
            </div>
          </div>
          <button
            type="button"
            className="pc-close"
            aria-label="Fechar carrinho"
            onClick={close}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              aria-hidden="true"
            >
              <path d="m7 7 10 10M7 17 17 7" />
            </svg>
          </button>
          <div className="pc-title">
            <h2 id="cart-title">
              {step === "cart"
                ? "Seu carrinho"
                : step === "dados"
                  ? "Seus dados"
                  : "Revisão"}
              <span>.</span>
            </h2>
            <span
              className="pc-count"
              aria-label={
                count +
                (count === 1 ? " item no carrinho" : " itens no carrinho")
              }
            >
              {count}
            </span>
          </div>
          <p id="cart-description">
            {!count
              ? "Encontre o próximo produto que vai fazer parte do seu dia."
              : step === "cart"
                ? "Suas escolhas, reunidas em um só lugar. Escolha a entrega e continue."
                : step === "dados"
                  ? "Preencha seus dados para a loja preparar o pedido."
                  : "Confira tudo antes de enviar o pedido para a loja."}
          </p>
          {count > 0 && (
            <ol className="pc-steps" aria-label="Etapas do pedido">
              {steps.map((item, index) => (
                <li
                  key={item.id}
                  aria-current={step === item.id ? "step" : undefined}
                  className={
                    steps.findIndex((s) => s.id === step) > index ? "done" : undefined
                  }
                >
                  <span>{index + 1}</span>
                  {item.label}
                </li>
              ))}
            </ol>
          )}
        </header>
        <div className="pc-body" ref={body}>
          {lines.length ? (
            <>
              <div hidden={step !== "cart"}>
              <div className="pc-list-heading">
                <span>PRODUTOS SELECIONADOS</span>
                <span>
                  {count} {count === 1 ? "item" : "itens"}
                </span>
              </div>
              <ul className="pc-products" role="list">
                {lines.map((product) => (
                  <li key={product.id}>
                    <div className="pc-product-photo">
                      <img
                        src={product.photos[0]}
                        alt=""
                        width="88"
                        height="100"
                      />
                    </div>
                    <div className="pc-product-info">
                      <small className="pc-condition">{product.category}</small>
                      <h3>{product.name}</h3>
                      <span className="pc-unit">
                        {money(product.price ?? 0)} por unidade
                      </span>
                      <div className="pc-item-bottom">
                        <div className="pc-quantity">
                          <button
                            type="button"
                            aria-label={
                              "Diminuir quantidade de " + product.name
                            }
                            onClick={() => changeQuantity(product.id, -1)}
                          >
                            −
                          </button>
                          <span aria-label="Quantidade">
                            {cart[product.id]}
                          </span>
                          <button
                            type="button"
                            disabled={cart[product.id] >= 99}
                            aria-label={
                              "Aumentar quantidade de " + product.name
                            }
                            onClick={() => changeQuantity(product.id, 1)}
                          >
                            +
                          </button>
                        </div>
                        <strong>
                          {money((product.price ?? 0) * cart[product.id])}
                        </strong>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="pc-remove"
                      aria-label={"Remover " + product.name}
                      onClick={() => removeProduct(product.id)}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5" />
                      </svg>
                    </button>
                  </li>
                ))}
              </ul>
              <ShippingQuote
                items={shippingItems(lines, cart)}
                selected={shipping}
                onSelect={setShipping}
              />
              {phone && <div className="pc-support">
                <WhatsAppIcon />
                <p>
                  <strong>Um atendimento para cada escolha.</strong>
                  <span>
                    A equipe confirma cores, disponibilidade e condições com
                    você.
                  </span>
                </p>
              </div>}
              </div>
              {step === "dados" && (
                <CheckoutForm
                  formId="pc-checkout-form"
                  customer={customer}
                  setCustomer={setCustomer}
                  delivery={delivery}
                  shippingCep={shipping?.cep}
                  onEditShipping={() => setStep("cart")}
                  onDone={() => setStep("revisao")}
                />
              )}
              {step === "revisao" && (
                <div className="pc-review">
                  <section>
                    <h3>Itens</h3>
                    <ul role="list">
                      {lines.map((product) => (
                        <li key={product.id}>
                          <span>
                            {cart[product.id]} × {product.name}
                          </span>
                          <b>{money((product.price ?? 0) * cart[product.id])}</b>
                        </li>
                      ))}
                    </ul>
                  </section>
                  <section>
                    <h3>Entrega</h3>
                    <p>
                      {shipping?.arranged ? "Entrega ou retirada a combinar com a loja. Frete sob consulta." : delivery
                        ? shipping?.label + " — " + money(shipping?.price ?? 0)
                        : "Retirada na loja" + (store.address ? " · " + store.address : " · local confirmado no atendimento")}
                    </p>
                    {delivery && (
                      <p>
                        {addressLines(customer).map((line) => (
                          <span key={line}>{line}</span>
                        ))}
                        {customer.reference && (
                          <span>Referência: {customer.reference}</span>
                        )}
                      </p>
                    )}
                  </section>
                  <section>
                    <h3>Cliente</h3>
                    <p>
                      <span>{customer.name}</span>
                      <span>CPF {customer.cpf}</span>
                      <span>WhatsApp {customer.phone}</span>
                      {customer.email && <span>{customer.email}</span>}
                    </p>
                    <button type="button" onClick={() => setStep("dados")}>
                      Editar dados
                    </button>
                  </section>
                </div>
              )}
            </>
          ) : (
            <div className="pc-empty">
              <div className="pc-empty-art">
                <span />
                <Icon kind="bag" />
                <i />
              </div>
              <small>ESPAÇO PARA NOVAS ESCOLHAS</small>
              <h3>
                Seu próximo favorito
                <br />
                ainda está na vitrine.
              </h3>
              <p>
                {store.isLegacy ? "Explore iPhones lacrados, seminovos e Apple Watch. Adicione os seus favoritos e monte o pedido no seu ritmo." : "Explore os produtos do catálogo. Adicione os seus favoritos e monte o pedido no seu ritmo."}
              </p>
              <button type="button" className="pc-explore" onClick={close}>
                Explorar produtos <Arrow />
              </button>
              {store.isLegacy && <div className="pc-empty-tags">
                <span>iPhones</span>
                <i />
                <span>Apple Watch</span>
              </div>}
            </div>
          )}
        </div>
        <footer className="pc-footer">
          {count > 0 ? (
            <>
              <div className="pc-total">
                <div>
                  <span>{shipping?.arranged ? "Subtotal dos produtos" : shipping ? "Total estimado" : "Subtotal estimado"}</span>
                  <small>
                    {count}{" "}
                    {count === 1 ? "produto no pedido" : "produtos no pedido"}
                    {shipping &&
                      (shipping.arranged ? " · entrega a combinar" : shipping.price
                        ? " + frete " + money(shipping.price)
                        : " · retirada na loja")}
                  </small>
                </div>
                <strong>{money(subtotal + (shipping?.price ?? 0))}</strong>
              </div>
              <p className="pc-disclaimer">
                Valores do catálogo. Disponibilidade e condições confirmadas
                pela loja antes da compra.
              </p>
              {step === "cart" && (
                <>
                  {needShipping && (
                    <p className="pc-shipping-error" role="alert">
                      Escolha uma opção de entrega para continuar.
                    </p>
                  )}
                  <button type="button" className="pc-checkout" onClick={next} disabled={!phone}>
                    <span>
                      <small>PRÓXIMO PASSO</small>Continuar para seus dados
                    </span>
                    <Arrow />
                  </button>
                </>
              )}
              {step === "dados" && (
                <button type="submit" form="pc-checkout-form" className="pc-checkout">
                  <span>
                    <small>PRÓXIMO PASSO</small>Revisar pedido
                  </span>
                  <Arrow />
                </button>
              )}
              {step === "revisao" && (checkout ? (
                <a
                  className="pc-checkout"
                  href={checkout}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <WhatsAppIcon />
                  <span>
                    <small>ÚLTIMO PASSO</small>Enviar pedido pelo WhatsApp
                  </span>
                  <Arrow />
                </a>
              ) : (
                <button className="pc-checkout" disabled>
                  WhatsApp indisponível
                </button>
              ))}
              {step === "cart" ? (
                <button type="button" className="pc-continue" onClick={close}>
                  Continuar comprando <Arrow />
                </button>
              ) : (
                <button
                  type="button"
                  className="pc-continue"
                  onClick={() => setStep(step === "revisao" ? "dados" : "cart")}
                >
                  Voltar
                </button>
              )}
              {!phone && <p>WhatsApp da loja ainda não configurado.</p>}
            </>
          ) : (
            <div className="pc-empty-footer">
              {phone ? <WhatsAppIcon /> : <Icon kind="bag" />}
              <div>
                <strong>Escolha no site. Combine com a loja.</strong>
                <p>{phone ? "Atendimento e finalização pelo WhatsApp." : "O WhatsApp da loja ainda não está disponível."}</p>
              </div>
            </div>
          )}
        </footer>
      </div>
    </dialog>
  );
}
