/**
 * Static Pix BR Code, for an already registered DICT key. No bank lookup or
 * payment confirmation is performed here.
 * Banco Central: Manual de Padrões para Iniciação do Pix v2.11.0, §§2.5–2.6.
 * https://www.bcb.gov.br/content/estabilidadefinanceira/pix/Regulamento_Pix/II_ManualdePadroesparaIniciacaodoPix.pdf
 * BR Code v2.0.0, table 1 (EMV sizes and CRC16/CCITT-FALSE).
 * https://aprendervalor.bcb.gov.br/content/config/Documents/BR_Code_MANUAL_Version_2_May_2020.pdf
 */
export const PIX_KEY_TYPES = [
  { value: "phone", label: "Telefone" },
  { value: "email", label: "E-mail" },
  { value: "cpf", label: "CPF" },
  { value: "cnpj", label: "CNPJ" },
  { value: "random", label: "Chave aleatória" },
] as const;
export type PixKeyType = typeof PIX_KEY_TYPES[number]["value"];
export type PixConfig = { key_type: PixKeyType; key: string; receiver_name: string; receiver_city: string };
export type PixConfigErrors = Partial<Record<keyof PixConfig, string>>;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bytes = (value: string) => new TextEncoder().encode(value).length;

function asciiName(value: string, maximum: number, label: string) {
  if (/[\u0000-\u001f\u007f]/.test(value)) throw new Error("Confira " + label + ".");
  const normalized = value.normalize("NFKD").replace(/\p{M}/gu, "").toUpperCase().replace(/\s+/g, " ").trim();
  if (!normalized || !/^[\x20-\x7e]+$/.test(normalized) || !/[A-Z]/.test(normalized)) throw new Error("Informe " + label + " em caracteres latinos.");
  if (bytes(normalized) > maximum) throw new Error("Use até " + maximum + " caracteres em " + label + ".");
  return normalized;
}
function cpfValid(value: string) {
  if (!/^\d{11}$/.test(value) || /^(\d)\1+$/.test(value)) return false;
  for (let length = 9; length <= 10; length++) {
    let sum = 0;
    for (let i = 0; i < length; i++) sum += Number(value[i]) * (length + 1 - i);
    const digit = (sum * 10) % 11;
    if (Number(value[length]) !== (digit === 10 ? 0 : digit)) return false;
  }
  return true;
}
function cnpjValid(value: string) {
  // Numeric and alphanumeric CNPJ use ASCII values minus 48 for the first 12
  // positions. The last two positions remain decimal check digits.
  if (!/^[A-Z0-9]{12}\d{2}$/.test(value) || /^(\d)\1+$/.test(value)) return false;
  for (let length = 12; length <= 13; length++) {
    let sum = 0, weight = length - 7;
    for (let i = 0; i < length; i++) {
      sum += (value.charCodeAt(i) - 48) * weight;
      weight = weight === 2 ? 9 : weight - 1;
    }
    const remainder = sum % 11;
    if (Number(value[length]) !== (remainder < 2 ? 0 : 11 - remainder)) return false;
  }
  return true;
}
export function normalizePixKey(type: PixKeyType, input: string) {
  const value = input.trim();
  let key = value;
  if (type === "phone") {
    if (!/^\+?[\d ().-]+$/.test(value)) throw new Error("Confira a chave Pix de telefone.");
    const digits = value.replace(/\D/g, "");
    if (value.startsWith("+")) key = "+" + digits;
    else if (/^\d{11}$/.test(digits)) key = "+55" + digits;
    else if (/^55\d{11}$/.test(digits)) key = "+" + digits;
    else throw new Error("Informe o telefone Pix com DDD ou com + e código do país.");
    if (!/^\+[1-9]\d{1,14}$/.test(key) || (key.startsWith("+55") && !/^\+55[1-9]\d9\d{8}$/.test(key))) throw new Error("Confira a chave Pix de telefone.");
  } else if (type === "email") {
    key = value.toLowerCase();
    // DICT's published key format; no network lookup is needed or performed.
    // https://bcb.gov.br/content/estabilidadefinanceira/pix/API-DICT.html
    if (!/^[a-z0-9.!#$'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/.test(key)) throw new Error("Confira a chave Pix de e-mail.");
  } else if (type === "cpf") {
    if (!/^[\d.\s-]+$/.test(value)) throw new Error("Confira o CPF da chave Pix.");
    key = value.replace(/\D/g, "");
    if (!cpfValid(key)) throw new Error("Confira o CPF da chave Pix.");
  } else if (type === "cnpj") {
    if (!/^[a-z\d.\s/-]+$/i.test(value)) throw new Error("Confira o CNPJ da chave Pix.");
    key = value.replace(/[.\s/-]/g, "").toUpperCase();
    if (!cnpjValid(key)) throw new Error("Confira o CNPJ da chave Pix.");
  } else if (type === "random") {
    key = value.toLowerCase();
    if (!uuid.test(key)) throw new Error("Confira a chave Pix aleatória completa.");
  } else throw new Error("Escolha o tipo da chave Pix.");
  if (bytes(key) < 1 || bytes(key) > 77) throw new Error("A chave Pix deve ter até 77 caracteres para este QR Code.");
  return key;
}

export function validatePixConfig(raw: unknown): PixConfigErrors {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { key_type: "Configure a chave Pix da loja." };
  const value = raw as Record<string, unknown>, errors: PixConfigErrors = {};
  const type = PIX_KEY_TYPES.find(item => item.value === value.key_type)?.value;
  if (!type) errors.key_type = "Escolha o tipo da chave Pix.";
  if (typeof value.key !== "string") errors.key = "Informe a chave Pix cadastrada no banco.";
  else if (type) { try { normalizePixKey(type, value.key); } catch (error) { errors.key = (error as Error).message; } }
  for (const [field, maximum, label] of [["receiver_name", 25, "nome do recebedor"], ["receiver_city", 15, "cidade do recebedor"]] as const) {
    if (typeof value[field] !== "string") errors[field] = "Informe " + label + ".";
    else { try { asciiName(value[field], maximum, label); } catch (error) { errors[field] = (error as Error).message; } }
  }
  return errors;
}
export function normalizePixConfig(raw: PixConfig): PixConfig {
  const errors = validatePixConfig(raw), first = Object.values(errors)[0];
  if (first) throw new Error(first);
  return {
    key_type: raw.key_type,
    key: normalizePixKey(raw.key_type, raw.key),
    receiver_name: asciiName(raw.receiver_name, 25, "nome do recebedor"),
    receiver_city: asciiName(raw.receiver_city, 15, "cidade do recebedor"),
  };
}

/** Protocol checksum only, not encryption or authentication. */
export function pixCrc16(value: string) {
  let crc = 0xffff;
  for (const byte of new TextEncoder().encode(value)) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}
function field(id: string, value: string) {
  const length = bytes(value);
  if (length < 1 || length > 99) throw new Error("O campo Pix excede o limite do BR Code.");
  return id + String(length).padStart(2, "0") + value;
}
/** A fixed-width base36 encoding retains every UUID bit, without customer PII. */
export function pixTransactionId(reference: string) {
  if (typeof reference !== "string" || !uuid.test(reference)) throw new Error("Referência de pagamento inválida.");
  return BigInt("0x" + reference.replace(/-/g, "")).toString(36).toUpperCase().padStart(25, "0");
}
export function buildPixPayload(raw: PixConfig, amountCents: number, txid: string) {
  const config = normalizePixConfig(raw);
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) throw new Error("Informe um valor Pix maior que zero, em centavos inteiros.");
  const amount = Math.floor(amountCents / 100) + "." + String(amountCents % 100).padStart(2, "0");
  if (amount.length > 13) throw new Error("O valor excede o limite do QR Code Pix.");
  if (typeof txid !== "string" || !/^[A-Za-z0-9]{1,25}$/.test(txid)) throw new Error("A referência Pix deve ter até 25 letras ou números.");
  const account = field("00", "br.gov.bcb.pix") + field("01", config.key);
  const body = field("00", "01") + field("26", account) + field("52", "0000") + field("53", "986") + field("54", amount) + field("58", "BR") + field("59", config.receiver_name) + field("60", config.receiver_city) + field("62", field("05", txid)) + "6304";
  return body + pixCrc16(body);
}
