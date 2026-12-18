import "server-only";
import { and, asc, desc, eq, inArray, isNull, max, sql } from "drizzle-orm";
import { z } from "zod";
import { nextDue, PLANS, situationOf } from "@/lib/billing";
import { isDay, localDay } from "@/lib/dates";
import { parseBRL } from "@/lib/money";
import { isValidPhone, normalizePhone } from "@/lib/phone";
import { audit } from "@/server/audit";
import type { Db } from "@/server/db/client";
import {
  memberships,
  PAYMENT_METHODS,
  platformSettings,
  session,
  storeBilling,
  storePayments,
  stores,
  user,
} from "@/server/db/schema";
import { RuleError } from "@/server/errors";
import { canCreateSegment } from "@/server/stores";

/*
 * Administração da AVANCE: as lojas que usam o sistema, a mensalidade de cada uma e a suspensão.
 * Enxerga cadastro e cobrança, nunca vendas, clientes ou agenda das lojas.
 */

type Reader = Pick<Db, "select">;

/** A loja da própria AVANCE: a primeira agência criada. Agências novas não ganham acesso a nada daqui. */
export async function platformStoreId(db: Reader): Promise<string | null> {
  const [row] = await db
    .select({ id: stores.id })
    .from(stores)
    .where(eq(stores.segment, "agencia"))
    .orderBy(asc(stores.createdAt), asc(stores.id))
    .limit(1);
  return row?.id ?? null;
}

declare const verified: unique symbol;
/** Só `asPlatformAdmin` cria este valor: nenhuma função abaixo roda sem passar por ela. */
export type PlatformAdmin = { userId: string; storeId: string; [verified]: true };

/**
 * Administrador: sócio da loja da AVANCE E com o e-mail na lista AGENCIA_EMAILS do servidor.
 * As duas coisas juntas: só o e-mail não basta (não é confirmado no cadastro) e só ser convidado também não.
 */
export async function asPlatformAdmin(db: Reader, who: { id: string; email: string }): Promise<PlatformAdmin | null> {
  if (!canCreateSegment(who.email, "agencia")) return null;
  const storeId = await platformStoreId(db);
  if (!storeId) return null;
  const [m] = await db
    .select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.storeId, storeId), eq(memberships.userId, who.id)));
  return m?.role === "owner" ? ({ userId: who.id, storeId } as PlatformAdmin) : null;
}

/* ---------------------------------------------------------------------------
 * Leitura
 * ------------------------------------------------------------------------- */

const ownersOf = (db: Reader, storeIds: string[]) =>
  storeIds.length
    ? db
        .select({ storeId: memberships.storeId, name: user.name, email: user.email })
        .from(memberships)
        .innerJoin(user, eq(user.id, memberships.userId))
        .where(and(inArray(memberships.storeId, storeIds), eq(memberships.role, "owner")))
        .orderBy(asc(memberships.createdAt))
    : Promise.resolve([]);

export async function platformOverview(db: Reader, admin: PlatformAdmin, today = localDay()) {
  const month = today.slice(0, 7);
  const [rows, seen, [paid]] = await Promise.all([
    db
      .select({ id: stores.id, name: stores.name, segment: stores.segment, status: stores.status, createdAt: stores.createdAt, billing: storeBilling })
      .from(stores)
      .leftJoin(storeBilling, eq(storeBilling.storeId, stores.id))
      .where(sql`${stores.id} <> ${admin.storeId}`)
      .orderBy(asc(stores.name)),
    db
      .select({ storeId: memberships.storeId, at: max(session.updatedAt) })
      .from(memberships)
      .innerJoin(session, eq(session.userId, memberships.userId))
      .groupBy(memberships.storeId),
    db
      .select({ total: sql<string>`coalesce(sum(${storePayments.amountCents}), 0)` })
      .from(storePayments)
      .where(and(isNull(storePayments.voidedAt), sql`to_char(${storePayments.paidOn}, 'YYYY-MM') = ${month}`)),
  ]);
  const owners = await ownersOf(db, rows.map((r) => r.id));
  const list = rows.map((r) => ({
    ...r,
    situation: situationOf(r.status, r.billing, today),
    owner: owners.find((o) => o.storeId === r.id) ?? null,
    lastSeen: seen.find((s) => s.storeId === r.id)?.at ?? null,
  }));
  const paying = list.filter((r) => r.status === "active" && r.billing?.plan === "monthly");
  return {
    stores: list,
    payingCount: paying.length,
    monthlyCents: paying.reduce((n, r) => n + r.billing!.priceCents, 0),
    receivedCents: Number(paid.total),
    lateCount: list.filter((r) => r.situation === "late").length,
  };
}

export async function platformStore(db: Reader, admin: PlatformAdmin, storeId: string) {
  if (storeId === admin.storeId) return null;
  const [row] = await db
    .select({ id: stores.id, name: stores.name, segment: stores.segment, status: stores.status, createdAt: stores.createdAt, billing: storeBilling })
    .from(stores)
    .leftJoin(storeBilling, eq(storeBilling.storeId, stores.id))
    .where(eq(stores.id, storeId));
  if (!row) return null;
  const [owners, payments] = await Promise.all([ownersOf(db, [storeId]), listPayments(db, storeId)]);
  return { ...row, owners, payments, situation: situationOf(row.status, row.billing) };
}

const listPayments = (db: Reader, storeId: string) =>
  db.select().from(storePayments).where(eq(storePayments.storeId, storeId)).orderBy(desc(storePayments.createdAt)).limit(60);

export async function getPlatformSettings(db: Reader) {
  const [row] = await db.select().from(platformSettings).where(eq(platformSettings.id, "avance"));
  return { pixKey: row?.pixKey ?? null, pixName: row?.pixName ?? null, whatsapp: row?.whatsapp ?? null };
}

/** Mensalidade da loja, para o dono dela. */
export async function storeSubscription(db: Reader, storeId: string) {
  const [billing] = await db
    .select({ plan: storeBilling.plan, priceCents: storeBilling.priceCents, dueOn: storeBilling.dueOn })
    .from(storeBilling)
    .where(eq(storeBilling.storeId, storeId));
  return billing ?? null;
}

export async function subscriptionPayments(db: Reader, storeId: string) {
  return (await listPayments(db, storeId))
    .filter((p) => !p.voidedAt)
    .map((p) => ({ id: p.id, paidOn: p.paidOn, amountCents: p.amountCents, method: p.method, dueAfter: p.dueAfter }));
}

/* ---------------------------------------------------------------------------
 * Alteração
 * ------------------------------------------------------------------------- */

const price = z.string().transform((v, ctx) => {
  const cents = parseBRL(v);
  if (cents === null || cents <= 0 || cents > 10_000_000) {
    ctx.addIssue({ code: "custom", message: "Valor inválido. Ex.: 79,90" });
    return z.NEVER;
  }
  return cents;
});
const day = (message: string) => z.string().refine(isDay, message);
const phone = z
  .string()
  .transform((v) => normalizePhone(v))
  .refine((v) => v === null || isValidPhone(v), "WhatsApp inválido. Informe com DDD.");

const planSchema = z.discriminatedUnion("plan", [
  z.object({ plan: z.literal("monthly"), price, dueOn: day("Informe o próximo vencimento."), contactPhone: phone, note: z.string().trim().max(500) }),
  z.object({ plan: z.literal("trial"), dueOn: day("Informe até quando vai o teste."), contactPhone: phone, note: z.string().trim().max(500) }),
  z.object({ plan: z.literal("courtesy"), contactPhone: phone, note: z.string().trim().max(500) }),
]);
export type PlanInput = { plan: (typeof PLANS)[number]; price: string; dueOn: string; contactPhone: string; note: string };

const paymentSchema = z.object({
  amount: price,
  months: z.number().int().min(1, "Escolha quantos meses.").max(12, "No máximo 12 meses por vez."),
  paidOn: day("Informe o dia do pagamento."),
  method: z.enum(PAYMENT_METHODS, { error: "Escolha a forma de pagamento." }),
  /** Vencimento que estava na tela: se mudou, alguém já registrou. */
  expectedDueOn: z.string(),
});
export type PaymentInput = z.input<typeof paymentSchema>;

function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const r = schema.safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  return r.data;
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Trava a loja durante a mudança, para dois registros ao mesmo tempo não andarem o vencimento duas vezes. */
async function lockStore(tx: Tx, admin: PlatformAdmin, storeId: string) {
  const [s] = await tx.select().from(stores).where(eq(stores.id, storeId)).for("update");
  if (!s || s.id === admin.storeId) throw new RuleError("Loja não encontrada.");
  const [billing] = await tx.select().from(storeBilling).where(eq(storeBilling.storeId, storeId));
  return { store: s, billing: billing ?? null };
}

const log = (tx: Tx, admin: PlatformAdmin, storeId: string, action: string, data?: unknown) =>
  audit(tx, { storeId, userId: admin.userId, action, entity: "subscription", entityId: storeId, data });

export async function savePlan(db: Db, admin: PlatformAdmin, storeId: string, input: PlanInput) {
  const v = parse(planSchema, input);
  return db.transaction(async (tx) => {
    const { billing } = await lockStore(tx, admin, storeId);
    const dueOn = v.plan === "courtesy" ? null : v.dueOn;
    const set = {
      plan: v.plan,
      priceCents: v.plan === "monthly" ? v.price : 0,
      dueOn,
      // Mexer em outro campo não troca o dia combinado (vence dia 31, e este mês caiu no dia 28).
      dueDay: dueOn === null ? null : billing?.dueOn === dueOn && billing.dueDay ? billing.dueDay : Number(dueOn.slice(8, 10)),
      contactPhone: v.contactPhone,
      note: v.note || null,
    };
    await tx.insert(storeBilling).values({ storeId, ...set }).onConflictDoUpdate({ target: storeBilling.storeId, set: { ...set, updatedAt: new Date() } });
    await log(tx, admin, storeId, "subscription.plan", {
      from: billing && { plan: billing.plan, priceCents: billing.priceCents, dueOn: billing.dueOn },
      to: { plan: set.plan, priceCents: set.priceCents, dueOn },
    });
  });
}

/** Registra a mensalidade recebida, anda o vencimento e, se a loja estava suspensa e ficou em dia, reativa. */
export async function registerPayment(db: Db, admin: PlatformAdmin, storeId: string, input: PaymentInput, today = localDay()) {
  const v = parse(paymentSchema, input);
  if (v.paidOn > today) throw new RuleError("O dia do pagamento não pode ser no futuro.");
  return db.transaction(async (tx) => {
    const { store, billing } = await lockStore(tx, admin, storeId);
    if (billing?.plan !== "monthly" || !billing.dueOn || !billing.dueDay) throw new RuleError("Defina a mensalidade da loja antes de registrar.");
    if (billing.dueOn !== v.expectedDueOn) throw new RuleError("O vencimento já mudou. Atualize a página e confira se o pagamento já foi registrado.");
    const dueAfter = nextDue(billing.dueOn, billing.dueDay, v.months);
    await tx.insert(storePayments).values({
      storeId,
      amountCents: v.amount,
      months: v.months,
      paidOn: v.paidOn,
      method: v.method,
      dueBefore: billing.dueOn,
      dueAfter,
      createdBy: admin.userId,
    });
    await tx.update(storeBilling).set({ dueOn: dueAfter }).where(eq(storeBilling.storeId, storeId));
    const reactivated = store.status === "suspended" && dueAfter >= today;
    if (reactivated) await tx.update(stores).set({ status: "active" }).where(eq(stores.id, storeId));
    await log(tx, admin, storeId, "subscription.payment", { amountCents: v.amount, months: v.months, dueAfter, reactivated });
    return { dueAfter, reactivated, stillSuspended: store.status === "suspended" && !reactivated };
  });
}

/** Desfaz o último pagamento registrado e devolve o vencimento. O registro fica, marcado como desfeito. */
export async function voidPayment(db: Db, admin: PlatformAdmin, storeId: string, paymentId: string) {
  return db.transaction(async (tx) => {
    const { billing } = await lockStore(tx, admin, storeId);
    const [last] = await tx
      .select()
      .from(storePayments)
      .where(and(eq(storePayments.storeId, storeId), isNull(storePayments.voidedAt)))
      .orderBy(desc(storePayments.createdAt))
      .limit(1);
    if (!last || last.id !== paymentId) throw new RuleError("Só dá para desfazer o último pagamento registrado.");
    await tx.update(storePayments).set({ voidedAt: new Date() }).where(eq(storePayments.id, paymentId));
    // Se o vencimento foi ajustado à mão depois, fica como está.
    if (billing?.plan === "monthly" && billing.dueOn === last.dueAfter) {
      await tx.update(storeBilling).set({ dueOn: last.dueBefore }).where(eq(storeBilling.storeId, storeId));
    }
    await log(tx, admin, storeId, "subscription.void", { paymentId, amountCents: last.amountCents });
  });
}

/** Suspender bloqueia o acesso da equipe, tira os links públicos do ar e para os avisos. Nenhum dado é apagado. */
export async function setStoreStatus(db: Db, admin: PlatformAdmin, storeId: string, status: "active" | "suspended") {
  return db.transaction(async (tx) => {
    const { store } = await lockStore(tx, admin, storeId);
    if (store.status === status) return;
    await tx.update(stores).set({ status }).where(eq(stores.id, storeId));
    await log(tx, admin, storeId, status === "active" ? "store.reactivate" : "store.suspend");
  });
}

const settingsSchema = z.object({
  pixKey: z.string().trim().max(120, "Chave Pix muito longa."),
  pixName: z.string().trim().max(80, "Use no máximo 80 letras no nome."),
  whatsapp: phone,
});

export async function savePlatformSettings(db: Db, admin: PlatformAdmin, input: z.input<typeof settingsSchema>) {
  const v = parse(settingsSchema, input);
  const set = { pixKey: v.pixKey || null, pixName: v.pixName || null, whatsapp: v.whatsapp };
  await db.transaction(async (tx) => {
    await tx.insert(platformSettings).values({ id: "avance", ...set }).onConflictDoUpdate({ target: platformSettings.id, set: { ...set, updatedAt: new Date() } });
    await audit(tx, { storeId: admin.storeId, userId: admin.userId, action: "platform.settings", entity: "platform", entityId: "avance" });
  });
}
