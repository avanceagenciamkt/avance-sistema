/** Dinheiro sempre em centavos (inteiros). Nunca float para guardar ou somar valores. */

const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function formatBRL(cents: number): string {
  // Intl usa espaço não separável depois de "R$"; trocamos por espaço comum para leitura e testes.
  return BRL.format(cents / 100).replace(/ /g, " ");
}

/**
 * Lê o que a pessoa digitou ("45", "45,90", "R$ 1.234,50", "1234.5") e devolve centavos,
 * ou null se não for um valor válido.
 */
export function parseBRL(input: string): number | null {
  const s = input.replace(/R\$|\s/g, "").trim();
  if (!s) return null;
  let normalized: string;
  if (s.includes(",")) {
    // Formato brasileiro: ponto é milhar (em grupos de 3), vírgula é decimal.
    const [int, ...rest] = s.split(",");
    if (rest.length !== 1 || !/^(\d+|\d{1,3}(\.\d{3})+)$/.test(int)) return null;
    normalized = `${int.replace(/\./g, "")}.${rest[0]}`;
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    // "1.234" = mil duzentos e trinta e quatro reais.
    normalized = s.replace(/\./g, "");
  } else {
    normalized = s;
  }
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const [int, dec = ""] = normalized.split(".");
  return Number(int) * 100 + Number(dec.padEnd(2, "0"));
}

/** Para preencher um campo de edição: 4590 → "45,90". */
export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2).replace(".", ",");
}
