import { MAX_MONEY_INPUT_CENTS, parseMoneyInputCents } from "@/lib/money-input";

export type CatalogInstallment = {
  amount: number;
  count: number;
  total: number;
  rounding: number;
};

/** Uniform catalog installments round up to a cent; expose the full total to the editor. */
export function calculateCatalogInstallment(priceInput: string, monthsInput: string): CatalogInstallment {
  const price = parseMoneyInputCents(priceInput);
  if (price < 1) throw new Error("Informe um preço maior que zero para calcular a parcela.");

  const rawCount = monthsInput.trim();
  const count = /^\d+$/.test(rawCount) ? Number(rawCount) : NaN;
  if (!Number.isInteger(count) || count < 1 || count > 48) throw new Error("Informe de 1 a 48 parcelas inteiras.");
  if (price < count) throw new Error("O preço precisa permitir ao menos R$ 0,01 em cada parcela.");

  const amount = Math.floor(price / count) + (price % count ? 1 : 0);
  const total = amount * count;
  if (!Number.isSafeInteger(total) || total > MAX_MONEY_INPUT_CENTS) throw new Error("O total parcelado é muito alto. Ajuste o preço ou a quantidade de parcelas.");
  return { amount, count, total, rounding: total - price };
}
