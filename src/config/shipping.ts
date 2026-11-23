// CEP de onde a loja posta os pedidos (Rua Blumenau, Joinville/SC).
export const originCep = "89235155";

// Caixa usada no cálculo do frete, por categoria. Medidas em cm, peso em kg.
// Valores estimados: ajuste com as medidas reais das caixas que a loja usa.
export const packages: Record<
  string,
  { width: number; height: number; length: number; weight: number }
> = {
  Lacrado: { width: 11, height: 6, length: 18, weight: 0.5 },
  Seminovo: { width: 11, height: 6, length: 18, weight: 0.5 },
  "Apple Watch": { width: 11, height: 9, length: 13, weight: 0.4 },
};
export const defaultPackage = { width: 12, height: 8, length: 18, weight: 0.5 };

// IDs dos serviços dos Correios no Melhor Envio: 1 = PAC, 2 = SEDEX.
export const services = "1,2";
