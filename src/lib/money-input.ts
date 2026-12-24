/** The payment API accepts positive integer centavos, never localized strings. */
export const MAX_MONEY_INPUT_CENTS = 9_000_000_000_000;

/** Read whole reais naturally: typing 500 means R$ 500,00, not R$ 5,00. */
export function parseMoneyInputCents(value: string): number {
  const raw = value.trim().replace(/^R\$\s*/i, "");
  let whole: string, fraction: string;
  if (/^\d+(?:[,.]\d{1,2})?$/.test(raw)) {
    [whole, fraction = ""] = raw.split(/[,.]/);
  } else if (/^[1-9]\d{0,2}(?:\.\d{3})+,\d{1,2}$/.test(raw)) {
    const parts = raw.split(",");
    whole = parts[0].replaceAll(".", ""); fraction = parts[1];
  } else {
    throw new Error("Informe um valor em reais, como 500,00 ou 1.500,25.");
  }
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  if (cents > BigInt(MAX_MONEY_INPUT_CENTS)) throw new Error("O valor informado é muito alto.");
  return Number(cents);
}

/** Number only; the field renders its own fixed R$ prefix. Invalid text is not rewritten. */
export function formatMoneyInput(value: string): string {
  if (!value.trim()) return "";
  const cents = parseMoneyInputCents(value);
  return Math.floor(cents / 100).toLocaleString("pt-BR") + "," + String(cents % 100).padStart(2, "0");
}
