import { MAX_MONEY_INPUT_CENTS, parseMoneyInputCents } from "@/lib/money-input";

export type CardFeePayer = "customer" | "store";
export type CatalogInstallment = {
  price: number;
  target: number;
  feeBps: number;
  feePayer: CardFeePayer;
  amount: number;
  count: number;
  total: number;
  rounding: number;
  fee: number;
  net: number;
};

const basis = 10_000n;
const ceilDivide = (value: bigint, divisor: bigint) => (value + divisor - 1n) / divisor;
function validateFeeBps(value: number) {
  if (!Number.isInteger(value) || value < 0 || value > 9999) throw new Error("Informe uma taxa entre 0% e 99,99%.");
}

/** Percentage points use two decimal places: 5,25% = 525 basis points. */
export function parseCardFeeInput(value: string): number {
  const raw = value.trim().replace(/\s*%$/, "");
  if (!raw) {
    if (value.trim()) throw new Error("Informe a taxa da maquininha, como 5,25%.");
    return 0;
  }
  if (raw.length > 20 || !/^\d+(?:[,.]\d{1,2})?$/.test(raw)) throw new Error("Informe a taxa com até duas casas decimais, como 5,25%.");
  const [whole, fraction = ""] = raw.split(/[,.]/);
  const bps = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  if (bps > 9999n) throw new Error("Informe uma taxa entre 0% e 99,99%.");
  return Number(bps);
}

export function formatCardFeeBps(value: number): string {
  validateFeeBps(value);
  return Math.floor(value / 100) + "," + String(value % 100).padStart(2, "0");
}

export function formatCardFeeInput(value: string): string {
  return value.trim() ? formatCardFeeBps(parseCardFeeInput(value)) : "";
}

/** Conservative estimate only: operators may round fees or settle funds differently. */
export function estimateCatalogFee(total: number, feeBps: number): { fee: number; net: number } {
  validateFeeBps(feeBps);
  if (!Number.isSafeInteger(total) || total < 0 || total > MAX_MONEY_INPUT_CENTS) throw new Error("Confira o total parcelado.");
  const fee = Number(ceilDivide(BigInt(total) * BigInt(feeBps), basis));
  return { fee, net: total - fee };
}

/** Repasse recovers the cash price after the informed fee; the store option absorbs it. */
export function calculateCatalogInstallment(priceInput: string, monthsInput: string, feeInput = "0", feePayer: CardFeePayer = "customer"): CatalogInstallment {
  const price = parseMoneyInputCents(priceInput);
  if (price < 1) throw new Error("Informe um preço maior que zero para calcular a parcela.");

  const rawCount = monthsInput.trim();
  const count = /^\d+$/.test(rawCount) ? Number(rawCount) : NaN;
  if (!Number.isInteger(count) || count < 1 || count > 48) throw new Error("Informe de 1 a 48 parcelas inteiras.");
  if (price < count) throw new Error("O preço precisa permitir ao menos R$ 0,01 em cada parcela.");
  const feeBps = parseCardFeeInput(feeInput);
  if (feePayer !== "customer" && feePayer !== "store") throw new Error("Escolha quem absorve a taxa da maquininha.");
  const targetValue = feePayer === "customer" ? ceilDivide(BigInt(price) * basis, basis - BigInt(feeBps)) : BigInt(price);
  const amountValue = ceilDivide(targetValue, BigInt(count));
  const totalValue = amountValue * BigInt(count);
  if (totalValue > BigInt(MAX_MONEY_INPUT_CENTS)) throw new Error("O total parcelado é muito alto. Ajuste o preço, a taxa ou a quantidade de parcelas.");
  const amount = Number(amountValue), total = Number(totalValue), target = Number(targetValue);
  return { price, target, feeBps, feePayer, amount, count, total, rounding: total - target, ...estimateCatalogFee(total, feeBps) };
}
