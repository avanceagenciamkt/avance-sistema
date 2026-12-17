/**
 * Datas no fuso da loja. Por enquanto todas as lojas estão em Brasília (sem horário de verão desde 2019).
 * Quando houver loja em outro fuso, o fuso passa a ser uma configuração da loja.
 */
export const TIME_ZONE = "America/Sao_Paulo";
const OFFSET = "-03:00";

/** "2026-12-17" do dia de `d` no fuso da loja. */
export function localDay(d: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(d);
}

/** Início e fim (exclusivo) de um dia local, em instantes UTC. */
export function dayRange(day: string): { start: Date; end: Date } {
  const start = new Date(`${day}T00:00:00${OFFSET}`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start, end };
}

export function formatTime(d: Date): string {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit" }).format(d);
}

export function formatDate(d: Date | string): string {
  const date = typeof d === "string" ? new Date(`${d}T12:00:00${OFFSET}`) : d;
  return new Intl.DateTimeFormat("pt-BR", { timeZone: TIME_ZONE, day: "2-digit", month: "2-digit", year: "numeric" }).format(date);
}

export function formatDateTime(d: Date): string {
  return `${formatDate(d)} às ${formatTime(d)}`;
}

/** Dias inteiros entre `from` e agora. */
export function daysSince(from: Date, now: Date = new Date()): number {
  return Math.floor((now.getTime() - from.getTime()) / 86_400_000);
}
