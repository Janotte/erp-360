/** Formata centavos como moeda pt-BR. */
export function formatMoney(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

/** Série NFC-e com 3 dígitos, como em Configurações → NFC-e. */
export function formatSeries(series: number): string {
  return String(series).padStart(3, "0");
}

/** Quantidade com 3 casas decimais (como no mock). */
export function formatQty(value: number): string {
  return value.toLocaleString("pt-BR", {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  });
}

/**
 * Converte valor monetário digitado (pt-BR ou decimal simples) em centavos.
 * Retorna null se inválido ou ≤ 0.
 */
export function parseAmountToCents(raw: string): number | null {
  const trimmed = raw.trim().replace(/\s/g, "");
  if (!trimmed) {
    return null;
  }

  let normalized = trimmed;
  if (trimmed.includes(",")) {
    normalized = trimmed.replace(/\./g, "").replace(",", ".");
  }

  const value = Number(normalized);
  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }

  return Math.round(value * 100);
}
