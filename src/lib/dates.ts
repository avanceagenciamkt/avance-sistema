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

/** Instante de um dia e hora locais: ("2026-12-17", "14:30") → Date. */
export function localDateTime(day: string, time: string): Date {
  return new Date(`${day}T${time}:00${OFFSET}`);
}

/** "14:30" de um instante, no fuso da loja. */
export function localTime(d: Date): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
}

/** Minutos desde a meia-noite local. */
export function minutesOfDay(d: Date): number {
  const [h, m] = localTime(d).split(":").map(Number);
  return h * 60 + m;
}

/** Soma dias a "YYYY-MM-DD". */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00${OFFSET}`);
  d.setUTCDate(d.getUTCDate() + n);
  return localDay(d);
}

export function isDay(v: unknown): v is string {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
}

/** "Quinta-feira, 17 de dezembro" */
export function formatLongDay(day: string): string {
  const s = new Intl.DateTimeFormat("pt-BR", { timeZone: TIME_ZONE, weekday: "long", day: "numeric", month: "long" }).format(
    new Date(`${day}T12:00:00${OFFSET}`),
  );
  return s.charAt(0).toUpperCase() + s.slice(1);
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
