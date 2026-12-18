/** Agendamento online: tipos e cálculo de horários livres (sem banco, para servir à tela e aos testes). */

export type DayHours = { open: string; close: string; breakStart: string | null; breakEnd: string | null };
/** Índice 0 = domingo … 6 = sábado. `null`: fechado. */
export type WeekHours = Array<DayHours | null>;

export const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"] as const;

const DEFAULT_DAY: DayHours = { open: "09:00", close: "19:00", breakStart: null, breakEnd: null };
export const DEFAULT_HOURS: WeekHours = [null, ...Array.from({ length: 6 }, () => ({ ...DEFAULT_DAY }))];

export const SLOT_OPTIONS = [10, 15, 20, 30, 60];
export const NOTICE_OPTIONS = [
  { value: 0, label: "Sem antecedência" },
  { value: 30, label: "30 minutos" },
  { value: 60, label: "1 hora" },
  { value: 120, label: "2 horas" },
  { value: 240, label: "4 horas" },
  { value: 1440, label: "1 dia" },
];
export const MAX_DAYS_OPTIONS = [7, 15, 30, 60];

export function toMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

export function toTime(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

/** Dia da semana de "YYYY-MM-DD" (0 = domingo). */
export function weekdayOf(day: string): number {
  return new Date(`${day}T12:00:00Z`).getUTCDay();
}

/** "Barbearia do Zé" → "barbearia-do-ze" */
export function slugify(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 40)
    .replace(/^-+|-+$/g, "");
}

export type Busy = { start: number; end: number };

/**
 * Horários de início livres num dia, em minutos desde a meia-noite.
 * O atendimento inteiro precisa caber no expediente, fora do intervalo e sem encostar em outro.
 */
export function freeStarts(opts: {
  hours: DayHours | null;
  durationMin: number;
  slotMin: number;
  busy: Busy[];
  /** Primeiro minuto permitido (antecedência mínima); 0 se o dia todo vale. */
  earliest: number;
}): number[] {
  const { hours, durationMin, slotMin, busy, earliest } = opts;
  if (!hours) return [];
  const open = toMinutes(hours.open);
  const close = toMinutes(hours.close);
  const blocks = [...busy];
  if (hours.breakStart && hours.breakEnd) blocks.push({ start: toMinutes(hours.breakStart), end: toMinutes(hours.breakEnd) });
  const out: number[] = [];
  for (let t = open; t + durationMin <= close; t += slotMin) {
    if (t < earliest) continue;
    if (blocks.some((b) => b.start < t + durationMin && b.end > t)) continue;
    out.push(t);
  }
  return out;
}
