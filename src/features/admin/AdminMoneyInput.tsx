"use client";
import { useState, type InputHTMLAttributes } from "react";
import { formatMoneyInput, parseMoneyInputCents } from "@/lib/money-input";
import "./admin-money-input.css";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "defaultValue" | "onChange" | "inputMode" | "onBlur" | "maxLength" | "min" | "max" | "step"> & {
  value: string;
  onValueChange: (value: string) => void;
  minCents?: number;
};

export default function AdminMoneyInput({ value, onValueChange, minCents = 0, className, required, ...props }: Props) {
  const [invalid, setInvalid] = useState(false);
  return <span className="admin-money-input"><span aria-hidden="true">R$</span><input
    {...props} type="text" inputMode="decimal" autoComplete={props.autoComplete ?? "off"}
    className={className} value={value} required={required} maxLength={24}
    placeholder={props.placeholder ?? "0,00"} aria-invalid={invalid || props["aria-invalid"] || undefined}
    onChange={event => {
      event.currentTarget.setCustomValidity(""); setInvalid(false);
      onValueChange(event.currentTarget.value.replace(/^\s*R\$\s*/i, ""));
    }}
    onBlur={event => {
      let message = "";
      try {
        if (!value.trim()) { if (required) message = "Informe o valor em reais."; }
        else if (parseMoneyInputCents(value) < minCents) message = "Informe um valor maior que zero.";
        else onValueChange(formatMoneyInput(value));
      } catch (error) { message = error instanceof Error ? error.message : "Confira o valor em reais."; }
      event.currentTarget.setCustomValidity(message); setInvalid(Boolean(message));
    }}
  /></span>;
}
