"use client";
import { useEffect, useState } from "react";
import type { ShippingOption } from "@/app/api/frete/route";
import { money } from "@/lib/format";

export type Shipping = {
  label: string;
  price: number;
  id?: number;
  cep?: string;
};

const pickup: Shipping = { label: "Retirar na loja", price: 0 };

type Props = {
  items: { id: string; quantity: number }[];
  selected: Shipping | null;
  onSelect: (shipping: Shipping | null) => void;
};

const formatCep = (value: string) =>
  value.replace(/\D/g, "").slice(0, 8).replace(/^(\d{5})(\d)/, "$1-$2");

export function ShippingQuote({ items, selected, onSelect }: Props) {
  const [cep, setCep] = useState("");
  const [options, setOptions] = useState<ShippingOption[]>([]);
  const [quotedCep, setQuotedCep] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const [error, setError] = useState("");
  const key = JSON.stringify(items);

  // Se o carrinho muda, a cotação anterior deixa de valer.
  useEffect(() => {
    setOptions([]);
    setStatus("idle");
    if (selected?.cep) onSelect(null);
  }, [key]);

  async function quote() {
    const digits = cep.replace(/\D/g, "");
    if (digits.length !== 8) {
      setStatus("error");
      setError("Informe um CEP com 8 números.");
      return;
    }
    setStatus("loading");
    setOptions([]);
    if (selected?.cep) onSelect(null);
    try {
      const response = await fetch("/api/frete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cep: digits, items }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setOptions(data.options);
      setQuotedCep(formatCep(digits));
      setStatus("idle");
    } catch (reason) {
      setStatus("error");
      setError(
        reason instanceof Error && reason.message
          ? reason.message
          : "Não foi possível calcular o frete agora.",
      );
    }
  }

  const choose = (option: ShippingOption) =>
    onSelect({
      label:
        option.name +
        " (" +
        option.company +
        ") · até " +
        option.days +
        (option.days === 1 ? " dia útil" : " dias úteis"),
      price: option.price,
      id: option.id,
      cep: quotedCep,
    });

  return (
    <fieldset className="pc-shipping">
      <legend>Entrega</legend>
      <form
        className="pc-cep"
        onSubmit={(event) => {
          event.preventDefault();
          quote();
        }}
      >
        <label htmlFor="pc-cep-input" className="pc-sr-only">
          CEP de entrega
        </label>
        <input
          id="pc-cep-input"
          inputMode="numeric"
          autoComplete="postal-code"
          placeholder="Seu CEP"
          value={cep}
          onChange={(event) => setCep(formatCep(event.target.value))}
        />
        <button type="submit" disabled={status === "loading"}>
          {status === "loading" ? "Calculando…" : "Calcular"}
        </button>
      </form>
      {status === "error" && (
        <p className="pc-shipping-error" role="alert">
          {error}
        </p>
      )}
      <div className="pc-shipping-options" role="radiogroup" aria-label="Opções de entrega">
        {options.map((option) => (
          <label key={option.id}>
            <input
              type="radio"
              name="pc-shipping"
              checked={selected?.id === option.id && selected.cep === quotedCep}
              onChange={() => choose(option)}
            />
            <span>
              <strong>{option.name}</strong>
              <small>
                {option.company} · até {option.days}{" "}
                {option.days === 1 ? "dia útil" : "dias úteis"}
              </small>
            </span>
            <b>{money(option.price)}</b>
          </label>
        ))}
        <label>
          <input
            type="radio"
            name="pc-shipping"
            checked={selected?.label === pickup.label}
            onChange={() => onSelect(pickup)}
          />
          <span>
            <strong>Retirar na loja</strong>
            <small>Alameda das Palmeiras, 240 · Joinville</small>
          </span>
          <b>Grátis</b>
        </label>
      </div>
    </fieldset>
  );
}
