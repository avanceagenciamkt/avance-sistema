import "server-only";
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { dayRange } from "@/lib/dates";
import { audit } from "@/server/audit";
import type { Db } from "@/server/db/client";
import {
  cashSessions,
  customers,
  loyaltyEvents,
  PAYMENT_METHODS,
  professionals,
  type PaymentMethod,
  saleItems,
  sales,
  services,
  stores,
} from "@/server/db/schema";
import { assertCan, RuleError, type Actor } from "@/server/errors";

export const itemSchema = z.union([
  z.object({
    serviceId: z.string().min(1),
    quantity: z.number().int().min(1).max(99),
  }),
  z.object({
    description: z.string().trim().min(2, "Descreva o item avulso.").max(60),
    unitPriceCents: z.number().int().min(1, "Informe o valor do item avulso.").max(10_000_000),
    quantity: z.number().int().min(1).max(99),
  }),
]);

export const saleSchema = z.object({
  customerId: z.string().min(1).nullable(),
  items: z.array(itemSchema).min(1, "Escolha pelo menos um serviço ou item.").max(30),
  paymentMethod: z.enum(PAYMENT_METHODS, { error: "Escolha a forma de pagamento." }),
  giveStamp: z.boolean(),
  professionalId: z.string().min(1).nullable().optional(),
});

export type SaleInput = z.input<typeof saleSchema>;

export type SaleResult = {
  saleId: string;
  totalCents: number;
  stamped: boolean;
  stamps: number | null;
  cardComplete: boolean;
};

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export type SaleLine = {
  serviceId: string | null;
  description: string;
  unitPriceCents: number;
  quantity: number;
};

/**
 * Grava uma venda dentro de uma transação já aberta: itens, vínculo com o caixa aberto,
 * última visita e carimbo. Usada pelo Balcão, pela Agenda e pelos Pedidos.
 */
export async function insertSale(
  tx: Tx,
  actor: Actor,
  data: {
    customerId: string | null;
    lines: SaleLine[];
    paymentMethod: PaymentMethod;
    giveStamp: boolean;
    occurredAt?: Date;
    professionalId?: string | null;
  },
): Promise<SaleResult> {
  const [store] = await tx.select().from(stores).where(eq(stores.id, actor.storeId));
  if (!store) throw new RuleError("Loja não encontrada.");
  if (!data.lines.length) throw new RuleError("Escolha pelo menos um serviço ou item.");
  const totalCents = data.lines.reduce((sum, l) => sum + l.unitPriceCents * l.quantity, 0);

  if (data.customerId) {
    const [c] = await tx
      .select({ id: customers.id })
      .from(customers)
      .where(and(eq(customers.id, data.customerId), eq(customers.storeId, actor.storeId), isNull(customers.deletedAt)));
    if (!c) throw new RuleError("Cliente não encontrado.");
  }
  if (data.professionalId) {
    const [p] = await tx
      .select({ id: professionals.id })
      .from(professionals)
      .where(and(eq(professionals.id, data.professionalId), eq(professionals.storeId, actor.storeId)));
    if (!p) throw new RuleError("Profissional não encontrado.");
  }

  const [openCash] = await tx
    .select({ id: cashSessions.id })
    .from(cashSessions)
    .where(and(eq(cashSessions.storeId, actor.storeId), eq(cashSessions.status, "open")))
    .limit(1);

  const [sale] = await tx
    .insert(sales)
    .values({
      storeId: actor.storeId,
      cashSessionId: openCash?.id ?? null,
      customerId: data.customerId,
      professionalId: data.professionalId ?? null,
      paymentMethod: data.paymentMethod,
      totalCents,
      createdBy: actor.userId,
      ...(data.occurredAt ? { occurredAt: data.occurredAt } : {}),
    })
    .returning();
  await tx.insert(saleItems).values(
    data.lines.map((l, position) => ({ ...l, position, storeId: actor.storeId, saleId: sale.id, totalCents: l.unitPriceCents * l.quantity })),
  );

  let stamped = false;
  let stamps: number | null = null;
  if (data.customerId) {
    // Última visita nunca volta no tempo (um atendimento antigo concluído depois não a altera).
    await tx
      .update(customers)
      .set({ lastVisitAt: sql`greatest(coalesce(${customers.lastVisitAt}, ${sale.occurredAt}), ${sale.occurredAt})` })
      .where(eq(customers.id, data.customerId));
    if (data.giveStamp && store.loyaltyEnabled) {
      // Atômico: só soma se o cartão ainda não estiver completo.
      const [up] = await tx
        .update(customers)
        .set({ stamps: sql`${customers.stamps} + 1` })
        .where(and(eq(customers.id, data.customerId), lt(customers.stamps, store.loyaltyTotal)))
        .returning({ stamps: customers.stamps });
      if (up) {
        stamped = true;
        await tx.insert(loyaltyEvents).values({
          storeId: actor.storeId,
          customerId: data.customerId,
          type: "stamp",
          delta: 1,
          saleId: sale.id,
          userId: actor.userId,
        });
      }
    }
    const [c] = await tx.select({ stamps: customers.stamps }).from(customers).where(eq(customers.id, data.customerId));
    stamps = c.stamps;
  }

  return {
    saleId: sale.id,
    totalCents,
    stamped,
    stamps,
    cardComplete: stamps !== null && store.loyaltyEnabled && stamps >= store.loyaltyTotal,
  };
}

/** Transforma os itens escolhidos na tela em linhas de venda, com o preço do cadastro (nunca o da tela). */
export async function resolveLines(tx: Tx, storeId: string, items: z.output<typeof itemSchema>[]): Promise<SaleLine[]> {
  const ids = items.flatMap((i) => ("serviceId" in i ? [i.serviceId] : []));
  const found = ids.length
    ? await tx
        .select()
        .from(services)
        .where(and(eq(services.storeId, storeId), eq(services.active, true), inArray(services.id, ids)))
    : [];
  const byId = new Map(found.map((s) => [s.id, s]));
  return items.map((i) => {
    if ("serviceId" in i) {
      const s = byId.get(i.serviceId);
      if (!s) throw new RuleError("Um dos serviços escolhidos não está mais disponível. Recarregue a tela.");
      return { serviceId: s.id, description: s.name, unitPriceCents: s.priceCents, quantity: i.quantity };
    }
    return { serviceId: null, description: i.description, unitPriceCents: i.unitPriceCents, quantity: i.quantity };
  });
}

/** Registra uma venda no balcão: ou grava tudo (venda, itens, carimbo), ou nada. */
export async function registerSale(db: Db, actor: Actor, input: SaleInput): Promise<SaleResult> {
  assertCan(actor, "sales.create");
  const parsed = saleSchema.safeParse(input);
  if (!parsed.success) throw new RuleError(parsed.error.issues[0].message);
  const data = parsed.data;
  return db.transaction(async (tx) =>
    insertSale(tx, actor, {
      customerId: data.customerId,
      lines: await resolveLines(tx, actor.storeId, data.items),
      paymentMethod: data.paymentMethod,
      giveStamp: data.giveStamp,
      professionalId: data.professionalId ?? null,
    }),
  );
}

/** Estorna uma venda: ela sai do faturamento, o carimbo dela é tirado, e fica o registro de quem fez e por quê. */
export async function voidSale(db: Db, actor: Actor, saleId: string, reason: string) {
  assertCan(actor, "sales.refund");
  const why = reason.trim();
  if (why.length < 3) throw new RuleError("Informe o motivo do estorno.");
  if (why.length > 200) throw new RuleError("Use no máximo 200 caracteres no motivo.");

  return db.transaction(async (tx) => {
    const [sale] = await tx
      .update(sales)
      .set({ status: "voided", voidedAt: new Date(), voidedBy: actor.userId, voidReason: why })
      .where(and(eq(sales.id, saleId), eq(sales.storeId, actor.storeId), eq(sales.status, "completed")))
      .returning();
    if (!sale) throw new RuleError("Venda não encontrada ou já estornada.");

    let stampRemoved = false;
    if (sale.customerId) {
      const [stamp] = await tx
        .select({ id: loyaltyEvents.id })
        .from(loyaltyEvents)
        .where(and(eq(loyaltyEvents.saleId, sale.id), eq(loyaltyEvents.type, "stamp")));
      if (stamp) {
        const [up] = await tx
          .update(customers)
          .set({ stamps: sql`${customers.stamps} - 1` })
          .where(and(eq(customers.id, sale.customerId), gt(customers.stamps, 0)))
          .returning({ stamps: customers.stamps });
        if (up) {
          stampRemoved = true;
          await tx.insert(loyaltyEvents).values({
            storeId: actor.storeId,
            customerId: sale.customerId,
            type: "reversal",
            delta: -1,
            saleId: sale.id,
            userId: actor.userId,
          });
        }
      }
    }

    await audit(tx, {
      storeId: actor.storeId,
      userId: actor.userId,
      action: "sale.void",
      entity: "sale",
      entityId: sale.id,
      data: { totalCents: sale.totalCents, reason: why, stampRemoved },
    });
    return { stampRemoved };
  });
}

/** Resgata o brinde: tira os carimbos do cartão completo e registra quem entregou. */
export async function redeemReward(db: Db, actor: Actor, customerId: string) {
  assertCan(actor, "rewards.redeem");
  return db.transaction(async (tx) => {
    const [store] = await tx.select().from(stores).where(eq(stores.id, actor.storeId));
    if (!store?.loyaltyEnabled) throw new RuleError("O cartão fidelidade está desligado nesta loja.");
    const [up] = await tx
      .update(customers)
      .set({ stamps: sql`${customers.stamps} - ${store.loyaltyTotal}` })
      .where(
        and(
          eq(customers.id, customerId),
          eq(customers.storeId, actor.storeId),
          isNull(customers.deletedAt),
          gte(customers.stamps, store.loyaltyTotal),
        ),
      )
      .returning({ stamps: customers.stamps });
    if (!up) throw new RuleError("O cartão deste cliente ainda não está completo.");
    await tx.insert(loyaltyEvents).values({
      storeId: actor.storeId,
      customerId,
      type: "redeem",
      delta: -store.loyaltyTotal,
      reward: store.loyaltyReward,
      userId: actor.userId,
    });
    await audit(tx, {
      storeId: actor.storeId,
      userId: actor.userId,
      action: "loyalty.redeem",
      entity: "customer",
      entityId: customerId,
      data: { reward: store.loyaltyReward, stamps: store.loyaltyTotal },
    });
    return { stamps: up.stamps };
  });
}

/** Vendas de um dia (no fuso da loja), com cliente e itens, e os totais por forma de pagamento. */
export async function salesOfDay(db: Db, storeId: string, day: string) {
  const { start, end } = dayRange(day);
  const rows = await db
    .select({
      sale: sales,
      customerName: customers.name,
    })
    .from(sales)
    .leftJoin(customers, eq(customers.id, sales.customerId))
    .where(and(eq(sales.storeId, storeId), gte(sales.occurredAt, start), lt(sales.occurredAt, end)))
    .orderBy(desc(sales.occurredAt));
  const items = rows.length
    ? await db
        .select({ saleId: saleItems.saleId, description: saleItems.description, quantity: saleItems.quantity })
        .from(saleItems)
        .where(and(eq(saleItems.storeId, storeId), inArray(saleItems.saleId, rows.map((r) => r.sale.id))))
        .orderBy(asc(saleItems.position))
    : [];

  const list = rows.map((r) => ({
    ...r.sale,
    customerName: r.customerName,
    items: items.filter((i) => i.saleId === r.sale.id),
  }));
  const done = list.filter((s) => s.status === "completed");
  const byPayment: Record<string, number> = {};
  for (const s of done) byPayment[s.paymentMethod] = (byPayment[s.paymentMethod] ?? 0) + s.totalCents;
  return {
    sales: list,
    totalCents: done.reduce((n, s) => n + s.totalCents, 0),
    count: done.length,
    byPayment,
  };
}
