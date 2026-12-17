import "server-only";
import { and, asc, desc, eq, gte, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { addMonths, daysInMonth, localDay, localMonth, monthRange } from "@/lib/dates";
import type { Db } from "@/server/db/client";
import {
  appointments,
  customers,
  orders,
  professionals,
  saleItems,
  sales,
  type PaymentMethod,
} from "@/server/db/schema";

type Reader = Pick<Db, "select">;

export type SaleRow = {
  occurredAt: Date;
  totalCents: number;
  paymentMethod: PaymentMethod;
  professionalId: string | null;
  customerId: string | null;
};

/** Vendas concluídas (estornadas não contam) num intervalo. */
export async function completedSales(db: Reader, storeId: string, start: Date, end: Date): Promise<SaleRow[]> {
  return db
    .select({
      occurredAt: sales.occurredAt,
      totalCents: sales.totalCents,
      paymentMethod: sales.paymentMethod,
      professionalId: sales.professionalId,
      customerId: sales.customerId,
    })
    .from(sales)
    .where(
      and(eq(sales.storeId, storeId), eq(sales.status, "completed"), gte(sales.occurredAt, start), lt(sales.occurredAt, end)),
    );
}

export function summarize(rows: SaleRow[]) {
  const revenueCents = rows.reduce((n, r) => n + r.totalCents, 0);
  const count = rows.length;
  return {
    revenueCents,
    count,
    ticketCents: count ? Math.round(revenueCents / count) : 0,
    customers: new Set(rows.map((r) => r.customerId).filter(Boolean)).size,
  };
}

/**
 * Período comparável do mês anterior. No mês corrente compara o mesmo trecho (do dia 1 até agora),
 * para não comparar meio mês com um mês inteiro.
 */
export function comparisonRange(month: string, now: Date = new Date()) {
  const cur = monthRange(month);
  const prev = monthRange(addMonths(month, -1));
  if (now >= cur.end) return { start: prev.start, end: prev.end, partial: false };
  const elapsed = Math.max(0, now.getTime() - cur.start.getTime());
  return { start: prev.start, end: new Date(Math.min(prev.end.getTime(), prev.start.getTime() + elapsed)), partial: true };
}

export async function dashboard(db: Reader, storeId: string, month: string, opts: { loyaltyTotal: number; now?: Date }) {
  const now = opts.now ?? new Date();
  const { start, end, firstDay } = monthRange(month);
  const cmp = comparisonRange(month, now);

  const [rows, prevRows, team, topItems] = await Promise.all([
    completedSales(db, storeId, start, end),
    completedSales(db, storeId, cmp.start, cmp.end),
    db.select({ id: professionals.id, name: professionals.name }).from(professionals).where(eq(professionals.storeId, storeId)),
    db
      .select({
        description: saleItems.description,
        quantity: sql<number>`sum(${saleItems.quantity})::int`,
        totalCents: sql<number>`sum(${saleItems.totalCents})::int`,
      })
      .from(saleItems)
      .innerJoin(sales, eq(sales.id, saleItems.saleId))
      .where(
        and(
          eq(sales.storeId, storeId),
          eq(sales.status, "completed"),
          gte(sales.occurredAt, start),
          lt(sales.occurredAt, end),
        ),
      )
      .groupBy(saleItems.description)
      .orderBy(desc(sql`sum(${saleItems.totalCents})`))
      .limit(6),
  ]);

  // Faturamento por dia do mês (dias sem venda aparecem com zero).
  const byDay = Array.from({ length: daysInMonth(month) }, (_, i) => ({
    day: `${month}-${String(i + 1).padStart(2, "0")}`,
    revenueCents: 0,
    count: 0,
  }));
  for (const r of rows) {
    const d = Number(localDay(r.occurredAt).slice(8, 10)) - 1;
    if (byDay[d]) {
      byDay[d].revenueCents += r.totalCents;
      byDay[d].count += 1;
    }
  }

  const byPayment = new Map<PaymentMethod, number>();
  const byPro = new Map<string, { revenueCents: number; count: number }>();
  for (const r of rows) {
    byPayment.set(r.paymentMethod, (byPayment.get(r.paymentMethod) ?? 0) + r.totalCents);
    if (r.professionalId) {
      const p = byPro.get(r.professionalId) ?? { revenueCents: 0, count: 0 };
      p.revenueCents += r.totalCents;
      p.count += 1;
      byPro.set(r.professionalId, p);
    }
  }
  const names = new Map(team.map((p) => [p.id, p.name]));

  return {
    month,
    firstDay,
    isCurrent: month === localMonth(now),
    current: summarize(rows),
    previous: { ...summarize(prevRows), partial: cmp.partial },
    byDay,
    byPayment: [...byPayment.entries()]
      .map(([method, revenueCents]) => ({ method, revenueCents }))
      .sort((a, b) => b.revenueCents - a.revenueCents),
    byProfessional: [...byPro.entries()]
      .map(([id, v]) => ({ id, name: names.get(id) ?? "Profissional", ...v }))
      .sort((a, b) => b.revenueCents - a.revenueCents),
    topItems,
    customers: await customerInsights(db, storeId, month, opts.loyaltyTotal, now),
  };
}

/** Clientes: novos no mês, cartões completos, quem sumiu e aniversariantes. */
export async function customerInsights(db: Reader, storeId: string, month: string, loyaltyTotal: number, now: Date) {
  const { start, end } = monthRange(month);
  const alive = and(eq(customers.storeId, storeId), isNull(customers.deletedAt));
  const lapsedSince = new Date(now.getTime() - LAPSED_DAYS * 86_400_000);
  const m = Number(month.slice(5, 7));

  const [[{ newCount }], cardsComplete, lapsed, birthdays] = await Promise.all([
    db
      .select({ newCount: sql<number>`count(*)::int` })
      .from(customers)
      .where(and(alive, gte(customers.createdAt, start), lt(customers.createdAt, end))),
    db
      .select({ id: customers.id, name: customers.name, phone: customers.phone, marketingConsent: customers.marketingConsent, stamps: customers.stamps })
      .from(customers)
      .where(and(alive, gte(customers.stamps, loyaltyTotal)))
      .orderBy(desc(customers.stamps), asc(customers.name))
      .limit(8),
    db
      .select({ id: customers.id, name: customers.name, phone: customers.phone, marketingConsent: customers.marketingConsent, lastVisitAt: customers.lastVisitAt })
      .from(customers)
      .where(and(alive, isNotNull(customers.lastVisitAt), lt(customers.lastVisitAt, lapsedSince)))
      // Os que sumiram há menos tempo primeiro: são os mais fáceis de trazer de volta.
      .orderBy(desc(customers.lastVisitAt))
      .limit(8),
    db
      .select({ id: customers.id, name: customers.name, phone: customers.phone, marketingConsent: customers.marketingConsent, birthday: customers.birthday })
      .from(customers)
      .where(and(alive, isNotNull(customers.birthday), sql`extract(month from ${customers.birthday}) = ${m}`))
      .orderBy(sql`extract(day from ${customers.birthday})`)
      .limit(12),
  ]);
  return { newCount, cardsComplete, lapsed, birthdays };
}

export const LAPSED_DAYS = 45;

/** Agenda: concluídos, faltas e cancelados no mês. */
export async function appointmentStats(db: Reader, storeId: string, month: string) {
  const { start, end } = monthRange(month);
  const rows = await db
    .select({ status: appointments.status, n: sql<number>`count(*)::int` })
    .from(appointments)
    .where(and(eq(appointments.storeId, storeId), gte(appointments.startsAt, start), lt(appointments.startsAt, end)))
    .groupBy(appointments.status);
  const get = (s: string) => rows.find((r) => r.status === s)?.n ?? 0;
  const done = get("done");
  const noShow = get("no_show");
  return { done, noShow, canceled: get("canceled"), noShowRate: done + noShow ? noShow / (done + noShow) : 0 };
}

/** Pedidos: entregues e cancelados no mês. */
export async function orderStats(db: Reader, storeId: string, month: string) {
  const { start, end } = monthRange(month);
  const rows = await db
    .select({ status: orders.status, n: sql<number>`count(*)::int` })
    .from(orders)
    .where(and(eq(orders.storeId, storeId), gte(orders.scheduledFor, start), lt(orders.scheduledFor, end)))
    .groupBy(orders.status);
  const get = (s: string) => rows.find((r) => r.status === s)?.n ?? 0;
  return { done: get("done"), canceled: get("canceled") };
}
