// Utilitários para dados brasileiros: máscaras, validação de CPF e busca de CEP.
export const digits = (value: string) => value.replace(/\D/g, "");

export const formatCep = (value: string) =>
  digits(value).slice(0, 8).replace(/^(\d{5})(\d)/, "$1-$2");

export const formatCpf = (value: string) =>
  digits(value)
    .slice(0, 11)
    .replace(/^(\d{3})(\d)/, "$1.$2")
    .replace(/^(\d{3}\.\d{3})(\d)/, "$1.$2")
    .replace(/^(\d{3}\.\d{3}\.\d{3})(\d)/, "$1-$2");

export const formatPhone = (value: string) => {
  const d = digits(value).slice(0, 11);
  if (d.length <= 2) return d.replace(/^(\d+)/, "($1");
  if (d.length <= 6) return d.replace(/^(\d{2})(\d+)/, "($1) $2");
  if (d.length <= 10) return d.replace(/^(\d{2})(\d{4})(\d+)/, "($1) $2-$3");
  return d.replace(/^(\d{2})(\d{5})(\d+)/, "($1) $2-$3");
};

/** Mask a customer phone without silently cutting a country code or extra digits. */
export function formatContactPhone(value: string) {
  if (/[^\d\s()+.-]/.test(value)) return value;
  let number = digits(value);
  const international = value.trim().startsWith("+");
  if (international && (!value.trim().startsWith("+55") || number.length < 12)) return value;
  if ((number.length === 12 || number.length === 13) && number.startsWith("55")) number = number.slice(2);
  else if (international || number.length > 11) return value;
  return formatPhone(number);
}

export function isValidCpf(value: string) {
  const d = digits(value);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  for (const size of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < size; i++) sum += Number(d[i]) * (size + 1 - i);
    const check = ((sum * 10) % 11) % 10;
    if (check !== Number(d[size])) return false;
  }
  return true;
}

export type CepAddress = {
  street: string;
  district: string;
  city: string;
  state: string;
};

// ViaCEP é gratuito e aceita chamadas direto do navegador.
export async function lookupCep(cep: string): Promise<CepAddress | null> {
  const d = digits(cep);
  if (d.length !== 8) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const response = await fetch("https://viacep.com.br/ws/" + d + "/json/", {
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const data = await response.json();
    if (data.erro) return null;
    return {
      street: data.logradouro ?? "",
      district: data.bairro ?? "",
      city: data.localidade ?? "",
      state: data.uf ?? "",
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
