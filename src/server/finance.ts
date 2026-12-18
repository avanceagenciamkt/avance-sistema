import "server-only";
import { and, asc, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { formatMonth, isDay, localDay, monthRange, sameDayInMonth } from "@/lib/dates";
import { parseBRL } from "@/lib/money";
import { audit } from "@/server/audit";
import type { Db } from "@/server/db/client";
import { deliverableSteps, EXPENSE_CATEGORIES, expenses, professionals } from "@/server/db/schema";
import { assertCan, isUniqueViolation, RuleError, type Actor } from "@/server/errors";
import { completedSales, summarize } from "@/server/reports";

type Reader = Pick<Db, "select">;

/** Categorias que a pessoa escolhe; "comissao" só nasce pelo cálculo de comissões. */
export const MANUAL_CATEGORIES = EXPENSE_CATEGORIES.filter((c) => c !== "comissao");

const expenseSchema = z.object({
  description: z.string().trim().min(2, "Descreva a despesa.").max(80, "Use no máximo 80 caracteres."),
  category: z.enum(MANUAL_CATEGORIES as [string, ...string[]], { error: "Escolha a categoria." }),
  amount: z.string(),
  dueDate: z.string().refine(isDay, "Data de vencimento inválida."),
  paid: z.boolean().default(false),
  repeatMonths: z.number().int().min(1, "Repetir: de 1 a 12 meses.").max(12, "Repetir: de 1 a 12 meses.").default(1),
});

export type ExpenseInput = z.input<typeof expenseSchema>;

/** Lança a despesa; com `repeatMonths` > 1, cria uma por mês (aluguel, internet…), cada uma com seu vencimento. */
export async function createExpense(db: Db, actor: Actor, input: ExpenseInput) {
  assertCan(actor, "finance.edit");
  const r = expenseSchema.safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  const amountCents = parseBRL(r.data.amount);
  if (!amountCents || amountCents > 100_000_000) throw new RuleError("Informe um valor válido. Ex.: 1.200,00");
  const today = localDay();
  const rows = Array.from({ length: r.data.repeatMonths }, (_, i) => {
    const dueDate = sameDayInMonth(r.data.dueDate, i);
    return {
      storeId: actor.storeId,
      description: r.data.description,
      category: r.data.category as (typeof MANUAL_CATEGORIES)[number],
      amountCents,
      dueDate,
      // "Já paga" vale só para a primeira; as próximas ficam em aberto.
      paidOn: r.data.paid && i === 0 ? (dueDate < today ? dueDate : today) : null,
      createdBy: actor.userId,
    };
  });
  return db.insert(expenses).values(rows).returning();
}

async function getOwn(db: Reader, actor: Actor, id: string) {
  const [e] = await db
    .select()
    .from(expenses)
    .where(and(eq(expenses.id, id), eq(expenses.storeId, actor.storeId), isNull(expenses.deletedAt)));
  if (!e) throw new RuleError("Despesa não encontrada.");
  return e;
}

export async function payExpense(db: Db, actor: Actor, id: string, paidOn: string = localDay()) {
  assertCan(actor, "finance.edit");
  if (!isDay(paidOn)) throw new RuleError("Data de pagamento inválida.");
  if (paidOn > localDay()) throw new RuleError("A data de pagamento não pode ser no futuro.");
  const e = await getOwn(db, actor, id);
  if (e.paidOn) throw new RuleError("Esta despesa já está paga.");
  const [row] = await db.update(expenses).set({ paidOn }).where(eq(expenses.id, id)).returning();
  return row;
}

export async function unpayExpense(db: Db, actor: Actor, id: string) {
  assertCan(actor, "finance.edit");
  const e = await getOwn(db, actor, id);
  if (!e.paidOn) throw new RuleError("Esta despesa já está em aberto.");
  return db.transaction(async (tx) => {
    const [row] = await tx.update(expenses).set({ paidOn: null }).where(eq(expenses.id, id)).returning();
    await audit(tx, {
      storeId: actor.storeId,
      userId: actor.userId,
      action: "expense.unpay",
      entity: "expense",
      entityId: id,
      data: { paidOn: e.paidOn, amountCents: e.amountCents },
    });
    return row;
  });
}

/** Exclusão lógica, com registro de auditoria. */
export async function deleteExpense(db: Db, actor: Actor, id: string) {
  assertCan(actor, "finance.edit");
  const e = await getOwn(db, actor, id);
  await db.transaction(async (tx) => {
    await tx.update(expenses).set({ deletedAt: new Date() }).where(eq(expenses.id, id));
    // Repasse da agência excluído: as etapas voltam para "a repassar".
    await tx
      .update(deliverableSteps)
      .set({ payoutExpenseId: null })
      .where(and(eq(deliverableSteps.storeId, actor.storeId), eq(deliverableSteps.payoutExpenseId, id)));
    await audit(tx, {
      storeId: actor.storeId,
      userId: actor.userId,
      action: "expense.delete",
      entity: "expense",
      entityId: id,
      data: { description: e.description, amountCents: e.amountCents, dueDate: e.dueDate, paidOn: e.paidOn },
    });
  });
}

/** Despesas com vencimento no mês. */
export async function expensesOfMonth(db: Reader, storeId: string, month: string) {
  const { firstDay, lastDay } = monthRange(month);
  return db
    .select()
    .from(expenses)
    .where(
      and(
        eq(expenses.storeId, storeId),
        isNull(expenses.deletedAt),
        gte(expenses.dueDate, firstDay),
        lte(expenses.dueDate, lastDay),
      ),
    )
    .orderBy(asc(expenses.dueDate), asc(expenses.createdAt));
}

/**
 * Resultado do mês = faturamento (vendas concluídas) − despesas com vencimento no mês, pagas ou não.
 * "Pago" e "a pagar" mostram quanto do total já saiu do caixa.
 */
export async function monthResult(db: Reader, storeId: string, month: string, today: string = localDay()) {
  const { start, end } = monthRange(month);
  const [rows, list] = await Promise.all([completedSales(db, storeId, start, end), expensesOfMonth(db, storeId, month)]);
  const revenueCents = summarize(rows).revenueCents;
  const expensesCents = list.reduce((n, e) => n + e.amountCents, 0);
  const paidCents = list.filter((e) => e.paidOn).reduce((n, e) => n + e.amountCents, 0);
  const overdue = list.filter((e) => !e.paidOn && e.dueDate < today);
  const byCategory = new Map<string, number>();
  for (const e of list) byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + e.amountCents);
  return {
    revenueCents,
    expensesCents,
    paidCents,
    openCents: expensesCents - paidCents,
    overdueCents: overdue.reduce((n, e) => n + e.amountCents, 0),
    overdueCount: overdue.length,
    resultCents: revenueCents - expensesCents,
    byCategory: [...byCategory.entries()]
      .map(([category, amountCents]) => ({ category, amountCents }))
      .sort((a, b) => b.amountCents - a.amountCents),
    expenses: list,
  };
}

/** Comissão de cada profissional no mês: vendas com o profissional × percentual. */
export async function commissions(db: Reader, storeId: string, month: string) {
  const { start, end } = monthRange(month);
  const [team, rows, launched] = await Promise.all([
    db
      .select()
      .from(professionals)
      .where(eq(professionals.storeId, storeId))
      .orderBy(asc(professionals.sortOrder), asc(professionals.name)),
    completedSales(db, storeId, start, end),
    db
      .select({ id: expenses.id, professionalId: expenses.professionalId, amountCents: expenses.amountCents, paidOn: expenses.paidOn })
      .from(expenses)
      .where(
        and(
          eq(expenses.storeId, storeId),
          eq(expenses.category, "comissao"),
          eq(expenses.refMonth, month),
          isNull(expenses.deletedAt),
        ),
      ),
  ]);
  return team
    .map((p) => {
      const mine = rows.filter((r) => r.professionalId === p.id);
      const salesCents = mine.reduce((n, r) => n + r.totalCents, 0);
      return {
        professionalId: p.id,
        name: p.name,
        active: p.active,
        percent: p.commissionPercent,
        salesCount: mine.length,
        salesCents,
        commissionCents: Math.round((salesCents * p.commissionPercent) / 100),
        expense: launched.find((e) => e.professionalId === p.id) ?? null,
      };
    })
    .filter((c) => c.active || c.salesCents > 0 || c.expense);
}

/** Lança a comissão do mês como despesa (vencimento no último dia do mês). Uma por profissional e mês. */
export async function launchCommission(db: Db, actor: Actor, professionalId: string, month: string) {
  assertCan(actor, "finance.edit");
  const list = await commissions(db, actor.storeId, month);
  const c = list.find((x) => x.professionalId === professionalId);
  if (!c) throw new RuleError("Profissional não encontrado.");
  if (c.expense) throw new RuleError("A comissão deste mês já foi lançada.");
  if (c.commissionCents <= 0) throw new RuleError("Não há comissão a lançar neste mês.");
  try {
    const [row] = await db
      .insert(expenses)
      .values({
        storeId: actor.storeId,
        description: `Comissão ${c.name} · ${formatMonth(month)}`,
        category: "comissao",
        amountCents: c.commissionCents,
        dueDate: monthRange(month).lastDay,
        professionalId,
        refMonth: month,
        createdBy: actor.userId,
      })
      .returning();
    return row;
  } catch (err) {
    if (isUniqueViolation(err)) throw new RuleError("A comissão deste mês já foi lançada.");
    throw err;
  }
}

export const expenseCount = (db: Reader, storeId: string) =>
  db
    .select({ n: sql<number>`count(*)::int` })
    .from(expenses)
    .where(and(eq(expenses.storeId, storeId), isNull(expenses.deletedAt)));
