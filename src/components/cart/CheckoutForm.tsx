"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Customer } from "@/lib/order";
import { useStore } from "@/components/store/StoreProvider";
import {
  digits,
  formatCpf,
  formatPhone,
  isValidCpf,
  lookupCep,
} from "@/lib/br";

type Field = keyof Customer;
type Errors = Partial<Record<Field, string>>;

type Props = {
  formId: string;
  customer: Customer;
  setCustomer: (customer: Customer) => void;
  delivery: boolean;
  shippingCep?: string;
  onEditShipping: () => void;
  onDone: () => void;
};

const states =
  "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ");

function validate(c: Customer, delivery: boolean): Errors {
  const e: Errors = {};
  if (c.name.trim().split(/\s+/).length < 2) e.name = "Informe nome e sobrenome.";
  if (!isValidCpf(c.cpf)) e.cpf = "CPF inválido. Confira os números.";
  if (![10, 11].includes(digits(c.phone).length))
    e.phone = "Informe o WhatsApp com DDD.";
  if (c.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email))
    e.email = "E-mail inválido.";
  if (delivery) {
    if (c.street.trim().length < 3) e.street = "Informe a rua.";
    if (!c.noNumber && !c.number.trim()) e.number = "Informe o número.";
    if (c.district.trim().length < 2) e.district = "Informe o bairro.";
    if (c.city.trim().length < 2) e.city = "Informe a cidade.";
    if (!states.includes(c.state)) e.state = "Escolha o estado.";
  }
  return e;
}

export function CheckoutForm({
  formId,
  customer,
  setCustomer,
  delivery,
  shippingCep,
  onEditShipping,
  onDone,
}: Props) {
  const store = useStore();
  const [errors, setErrors] = useState<Errors>({});
  const [lookup, setLookup] = useState<"idle" | "loading" | "notfound">("idle");
  const form = useRef<HTMLFormElement>(null);
  const latest = useRef(customer);
  latest.current = customer;

  const set = (field: Field, value: string | boolean) => {
    setCustomer({ ...latest.current, [field]: value });
    if (errors[field]) setErrors({ ...errors, [field]: undefined });
  };

  // Quando o CEP da entrega muda, busca o endereço e preenche os campos.
  useEffect(() => {
    if (!delivery || !shippingCep || shippingCep === latest.current.cep) return;
    let cancelled = false;
    setCustomer({ ...latest.current, cep: shippingCep });
    setLookup("loading");
    lookupCep(shippingCep).then((address) => {
      if (cancelled) return;
      if (!address) return setLookup("notfound");
      setLookup("idle");
      setCustomer({
        ...latest.current,
        cep: shippingCep,
        street: address.street || latest.current.street,
        district: address.district || latest.current.district,
        city: address.city,
        state: address.state,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [delivery, shippingCep]);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const found = validate(customer, delivery);
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      form.current
        ?.querySelector<HTMLElement>('[name="' + first + '"]')
        ?.focus();
      return;
    }
    onDone();
  }

  const input = (
    field: Field,
    label: string,
    props: React.InputHTMLAttributes<HTMLInputElement> & {
      format?: (value: string) => string;
      hint?: ReactNode;
    } = {},
  ) => {
    const { format, hint, className, ...rest } = props;
    const id = "pc-" + field;
    return (
      <div className={"pc-field " + (className ?? "")}>
        <label htmlFor={id}>{label}</label>
        <input
          id={id}
          name={field}
          value={customer[field] as string}
          onChange={(event) =>
            set(field, format ? format(event.target.value) : event.target.value)
          }
          aria-invalid={errors[field] ? true : undefined}
          aria-describedby={errors[field] ? id + "-error" : undefined}
          {...rest}
        />
        {errors[field] ? (
          <small id={id + "-error"} className="pc-field-error">
            {errors[field]}
          </small>
        ) : (
          hint && <small>{hint}</small>
        )}
      </div>
    );
  };

  return (
    <form
      id={formId}
      ref={form}
      className="pc-checkout-form"
      noValidate
      onSubmit={submit}
    >
      <fieldset>
        <legend>Seus dados</legend>
        {input("name", "Nome completo", { autoComplete: "name", className: "full" })}
        {input("cpf", "CPF", {
          inputMode: "numeric",
          placeholder: "000.000.000-00",
          format: formatCpf,
          hint: "Necessário para a nota fiscal.",
        })}
        {input("phone", "WhatsApp", {
          type: "tel",
          inputMode: "tel",
          autoComplete: "tel-national",
          placeholder: "(47) 99999-9999",
          format: formatPhone,
        })}
        {input("email", "E-mail (opcional)", {
          type: "email",
          autoComplete: "email",
          className: "full",
        })}
      </fieldset>

      {delivery ? (
        <fieldset>
          <legend>Endereço de entrega</legend>
          <div className="pc-field pc-cep-fixed full">
            <span>CEP</span>
            <p>
              <strong>{shippingCep}</strong>
              {lookup === "loading" && <small>Buscando endereço…</small>}
              {lookup === "notfound" && (
                <small>CEP não encontrado. Preencha o endereço abaixo.</small>
              )}
              <button type="button" onClick={onEditShipping}>
                Alterar CEP
              </button>
            </p>
          </div>
          {input("street", "Rua", { autoComplete: "address-line1", className: "full" })}
          <div className="pc-field">
            <label htmlFor="pc-number">Número</label>
            <input
              id="pc-number"
              name="number"
              inputMode="numeric"
              value={customer.noNumber ? "" : customer.number}
              disabled={customer.noNumber}
              onChange={(event) => set("number", event.target.value)}
              aria-invalid={errors.number ? true : undefined}
              aria-describedby={errors.number ? "pc-number-error" : undefined}
            />
            <label className="pc-check">
              <input
                type="checkbox"
                checked={customer.noNumber}
                onChange={(event) => set("noNumber", event.target.checked)}
              />
              Sem número
            </label>
            {errors.number && (
              <small id="pc-number-error" className="pc-field-error">
                {errors.number}
              </small>
            )}
          </div>
          {input("complement", "Complemento", {
            autoComplete: "address-line2",
            placeholder: "Apto, bloco, casa",
          })}
          {input("district", "Bairro", { className: "full" })}
          {input("city", "Cidade", { autoComplete: "address-level2" })}
          <div className="pc-field">
            <label htmlFor="pc-state">Estado</label>
            <select
              id="pc-state"
              name="state"
              autoComplete="address-level1"
              value={customer.state}
              onChange={(event) => set("state", event.target.value)}
              aria-invalid={errors.state ? true : undefined}
            >
              <option value="">UF</option>
              {states.map((uf) => (
                <option key={uf}>{uf}</option>
              ))}
            </select>
            {errors.state && <small className="pc-field-error">{errors.state}</small>}
          </div>
          {input("reference", "Ponto de referência (opcional)", {
            placeholder: "Ex.: em frente à padaria",
            className: "full",
          })}
        </fieldset>
      ) : (
        <p className="pc-pickup-note">
          {store.isLegacy ? (store.address ? "Retirada na loja: " + store.address + ". " : "Combine o local de retirada diretamente com a loja. ") + "A equipe combina o horário com você pelo WhatsApp." : "Entrega ou retirada e eventual frete serão combinados diretamente com a loja no atendimento."}
        </p>
      )}
      <p className="pc-privacy-note">
        Seus dados vão apenas na mensagem enviada à loja pelo WhatsApp. O site
        não guarda essas informações.
      </p>
    </form>
  );
}
