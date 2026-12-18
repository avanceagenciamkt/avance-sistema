import { addDays, addMonths, daysInMonth, localDay } from "./dates";

/* Mensalidade do próprio AVANCE Sistema (a que a loja paga para usar). */

export const PLANS = ["trial", "monthly", "courtesy"] as const;
export type Plan = (typeof PLANS)[number];

export const PLAN_LABEL: Record<Plan, string> = { trial: "Teste grátis", monthly: "Mensalidade", courtesy: "Cortesia" };

/** A partir de quantos dias antes do vencimento o dono vê o aviso. */
export const NOTICE_DAYS = 5;

export type Situation = "suspended" | "none" | "courtesy" | "trial" | "trialOver" | "ok" | "soon" | "late";

export const SITUATION: Record<Situation, { label: string; tone: "info" | "success" | "warning" | "danger" }> = {
  suspended: { label: "Suspensa", tone: "danger" },
  none: { label: "Sem plano", tone: "info" },
  courtesy: { label: "Cortesia", tone: "info" },
  trial: { label: "Em teste", tone: "success" },
  trialOver: { label: "Teste terminou", tone: "warning" },
  ok: { label: "Em dia", tone: "success" },
  soon: { label: "Vence em breve", tone: "warning" },
  late: { label: "Atrasada", tone: "danger" },
};

export type BillingState = { plan: Plan; dueOn: string | null } | null | undefined;

export function situationOf(status: "active" | "suspended", b: BillingState, today = localDay()): Situation {
  if (status === "suspended") return "suspended";
  if (!b) return "none";
  if (b.plan === "courtesy" || !b.dueOn) return "courtesy";
  if (b.plan === "trial") return b.dueOn < today ? "trialOver" : "trial";
  if (b.dueOn < today) return "late";
  return b.dueOn <= addDays(today, NOTICE_DAYS) ? "soon" : "ok";
}

/** Vencimento `months` meses depois, sempre no dia combinado (dia 31 vira o último dia nos meses curtos). */
export function nextDue(dueOn: string, dueDay: number, months: number): string {
  const month = addMonths(dueOn.slice(0, 7), months);
  return `${month}-${String(Math.min(dueDay, daysInMonth(month))).padStart(2, "0")}`;
}

/** Dias de `from` até `to` (negativo se `to` já passou). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
}
