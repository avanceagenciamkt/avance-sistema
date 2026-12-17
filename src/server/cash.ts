import "server-only";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { parseBRL } from "@/lib/money";
import { audit } from "@/server/audit";
import type { Db } from "@/server/db/client";
import {
  cashMovements,
  cashSessions,
  sales,
  user,
  type CashMovementType,
  type CashSession,
} from "@/server/db/schema";
import { assertCan, isUniqueViolation, RuleError, type Actor } from "@/server/errors";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Reader = Pick<Db, "select">;

const MAX_CENTS = 10_000_000; // R$ 100.000,00

function readAmount(input: string, label: string, allowZero = false): number {
  const cents = parseBRL(input);
  if (cents === null) throw new RuleError(`Informe ${label}. Ex.: 50,00`);
  if (cents > MAX_CENTS) throw new RuleError(`Valor de ${label} alto demais.`);
  if (!allowZero && cents === 0) throw new RuleError(`O valor de ${label} precisa ser maior que zero.`);
  return cents;
}

export async function getOpenSession(db: Reader, storeId: string): Promise<CashSession | null> {
  const [row] = await db
    .select()
    .from(cashSessions)
    .where(and(eq(cashSessions.storeId, storeId), eq(cashSessions.status, "open")))
    .limit(1);
  return row ?? null;
}

export async function lastClosedSession(db: Reader, storeId: string): Promise<CashSession | null> {
  const [row] = await db
    .select()
    .from(cashSessions)
    .where(and(eq(cashSessions.storeId, storeId), eq(cashSessions.status, "closed")))
    .orderBy(desc(cashSessions.closedAt))
    .limit(1);
  return row ?? null;
}

export async function openCash(db: Db, actor: Actor, input: { opening: string }) {
  assertCan(actor, "cash.operate");
  const openingCents = readAmount(input.opening, "o troco inicial", true);
  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(cashSessions)
        .values({ storeId: actor.storeId, openedBy: actor.userId, openingCents })
        .returning();
      await audit(tx, {
        storeId: actor.storeId,
        userId: actor.userId,
        action: "cash.open",
        entity: "cash_session",
        entityId: row.id,
        data: { openingCents },
      });
      return row;
    });
  } catch (err) {
    if (isUniqueViolation(err, "cash_sessions_one_open_uq")) throw new RuleError("O caixa já está aberto.");
    throw err;
  }
}

/** Totais de um turno: vendas por forma de pagamento, suprimentos, sangrias e o dinheiro esperado na gaveta. */
export async function computeTotals(db: Reader | Tx, session: CashSession) {
  const byMethod = await db
    .select({
      method: sales.paymentMethod,
      total: sql<number>`coalesce(sum(${sales.totalCents}), 0)::int`,
      count: sql<number>`count(*)::int`,
    })
    .from(sales)
    .where(and(eq(sales.cashSessionId, session.id), eq(sales.status, "completed")))
    .groupBy(sales.paymentMethod);

  const moves = await db
    .select({
      type: cashMovements.type,
      total: sql<number>`coalesce(sum(${cashMovements.amountCents}), 0)::int`,
    })
    .from(cashMovements)
    .where(eq(cashMovements.sessionId, session.id))
    .groupBy(cashMovements.type);

  const byPayment: Record<string, number> = {};
  let salesCount = 0;
  let salesTotal = 0;
  for (const r of byMethod) {
    byPayment[r.method] = r.total;
    salesCount += r.count;
    salesTotal += r.total;
  }
  const suprimentos = moves.find((m) => m.type === "suprimento")?.total ?? 0;
  const sangrias = moves.find((m) => m.type === "sangria")?.total ?? 0;
  const cashSales = byPayment.dinheiro ?? 0;
  return {
    byPayment,
    salesCount,
    salesTotal,
    cashSales,
    suprimentos,
    sangrias,
    expectedCents: session.openingCents + cashSales + suprimentos - sangrias,
  };
}

export type CashTotals = Awaited<ReturnType<typeof computeTotals>>;

export async function addMovement(
  db: Db,
  actor: Actor,
  input: { type: CashMovementType; amount: string; reason: string },
) {
  assertCan(actor, "cash.operate");
  if (input.type !== "suprimento" && input.type !== "sangria") throw new RuleError("Tipo de movimento inválido.");
  const label = input.type === "sangria" ? "a sangria" : "o suprimento";
  const amountCents = readAmount(input.amount, label);
  const reason = input.reason.trim();
  if (reason.length < 3) throw new RuleError("Informe o motivo.");
  if (reason.length > 120) throw new RuleError("Use no máximo 120 caracteres no motivo.");

  return db.transaction(async (tx) => {
    // Trava o turno para que duas sangrias simultâneas não passem do dinheiro da gaveta.
    const [session] = await tx
      .select()
      .from(cashSessions)
      .where(and(eq(cashSessions.storeId, actor.storeId), eq(cashSessions.status, "open")))
      .for("update");
    if (!session) throw new RuleError("O caixa está fechado. Abra o caixa primeiro.");

    if (input.type === "sangria") {
      const totals = await computeTotals(tx, session);
      if (amountCents > totals.expectedCents) {
        throw new RuleError("A sangria é maior que o dinheiro que deveria estar na gaveta. Confira o valor.");
      }
    }

    const [row] = await tx
      .insert(cashMovements)
      .values({
        storeId: actor.storeId,
        sessionId: session.id,
        type: input.type,
        amountCents,
        reason,
        userId: actor.userId,
      })
      .returning();
    await audit(tx, {
      storeId: actor.storeId,
      userId: actor.userId,
      action: `cash.${input.type}`,
      entity: "cash_session",
      entityId: session.id,
      data: { amountCents, reason },
    });
    return row;
  });
}

/**
 * Fecha o turno com o valor contado na gaveta. O esperado e a diferença ficam gravados
 * para conferência do dono (quem fecha não precisa ver o esperado: fechamento "às cegas").
 */
export async function closeCash(db: Db, actor: Actor, input: { counted: string; notes?: string }) {
  assertCan(actor, "cash.operate");
  const countedCents = readAmount(input.counted, "o dinheiro contado", true);
  const notes = input.notes?.trim() || null;
  if (notes && notes.length > 300) throw new RuleError("Use no máximo 300 caracteres na observação.");

  return db.transaction(async (tx) => {
    const [session] = await tx
      .select()
      .from(cashSessions)
      .where(and(eq(cashSessions.storeId, actor.storeId), eq(cashSessions.status, "open")))
      .for("update");
    if (!session) throw new RuleError("O caixa já está fechado.");

    const totals = await computeTotals(tx, session);
    const differenceCents = countedCents - totals.expectedCents;
    const [closed] = await tx
      .update(cashSessions)
      .set({
        status: "closed",
        closedAt: new Date(),
        closedBy: actor.userId,
        countedCents,
        expectedCents: totals.expectedCents,
        differenceCents,
        closingNotes: notes,
      })
      .where(eq(cashSessions.id, session.id))
      .returning();
    await audit(tx, {
      storeId: actor.storeId,
      userId: actor.userId,
      action: "cash.close",
      entity: "cash_session",
      entityId: session.id,
      data: { countedCents, expectedCents: totals.expectedCents, differenceCents },
    });
    return { session: closed, totals };
  });
}

export async function getSession(db: Reader, storeId: string, id: string) {
  const [row] = await db
    .select()
    .from(cashSessions)
    .where(and(eq(cashSessions.id, id), eq(cashSessions.storeId, storeId)))
    .limit(1);
  return row ?? null;
}

/** Movimentos do turno (com o nome de quem fez), do mais antigo ao mais novo. */
export async function sessionMovements(db: Reader, storeId: string, sessionId: string) {
  return db
    .select({
      id: cashMovements.id,
      type: cashMovements.type,
      amountCents: cashMovements.amountCents,
      reason: cashMovements.reason,
      createdAt: cashMovements.createdAt,
      userName: user.name,
    })
    .from(cashMovements)
    .leftJoin(user, eq(user.id, cashMovements.userId))
    .where(and(eq(cashMovements.storeId, storeId), eq(cashMovements.sessionId, sessionId)))
    .orderBy(asc(cashMovements.createdAt));
}

/** Vendas do turno, da mais nova para a mais antiga. */
export async function sessionSales(db: Reader, storeId: string, sessionId: string) {
  return db
    .select({
      id: sales.id,
      occurredAt: sales.occurredAt,
      paymentMethod: sales.paymentMethod,
      totalCents: sales.totalCents,
      status: sales.status,
    })
    .from(sales)
    .where(and(eq(sales.storeId, storeId), eq(sales.cashSessionId, sessionId)))
    .orderBy(desc(sales.occurredAt));
}

export async function listSessions(db: Reader, storeId: string, limit = 30) {
  return db
    .select()
    .from(cashSessions)
    .where(eq(cashSessions.storeId, storeId))
    .orderBy(desc(cashSessions.openedAt))
    .limit(limit);
}

/** Nomes de quem abriu e fechou, para mostrar no relatório. */
export async function userNames(db: Reader, ids: Array<string | null>) {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  if (!unique.length) return new Map<string, string>();
  const rows = await db
    .select({ id: user.id, name: user.name })
    .from(user)
    .where(inArray(user.id, unique));
  return new Map(rows.map((r) => [r.id, r.name]));
}
