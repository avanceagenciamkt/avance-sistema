import "server-only";
import { and, asc, count, eq, gt, gte, inArray, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { freeStarts, toMinutes, toTime, weekdayOf } from "@/lib/booking";
import { addDays, dayRange, isDay, localDateTime, localDay, minutesOfDay } from "@/lib/dates";
import { formatBRL, parseBRL } from "@/lib/money";
import { SEGMENT_INFO } from "@/lib/segments";
import { lockStore } from "@/server/agenda";
import { audit } from "@/server/audit";
import { findBookingStore, linkSettingsSchema } from "@/server/booking";
import type { Db } from "@/server/db/client";
import { bookingClosures, bookingSettings, customers, orderItems, orders, productPhotos, services, stores, type OrderStatus } from "@/server/db/schema";
import { assertCan, isUniqueViolation, RuleError, type Actor } from "@/server/errors";
import { contactFields, customerFromLink, hash, hitLimit, newToken } from "@/server/public-link";

type Reader = Pick<Db, "select">;

/** Pedidos futuros que um mesmo telefone pode ter em aberto pelo link. */
export const MAX_OPEN_ORDERS = 3;
const MAX_PER_IP_HOUR = 10;
const ACTIVE: OrderStatus[] = ["received", "preparing", "ready"];

export const findOrderStore = (db: Reader, slug: string) => findBookingStore(db, slug, "pedidos");
export type OrderStore = NonNullable<Awaited<ReturnType<typeof findOrderStore>>>;

/* ---------------------------------------------------------------------------
 * Ajustes (dono)
 * ------------------------------------------------------------------------- */

const money = (message: string) =>
  z.string().transform((v, ctx) => {
    if (!v.trim()) return 0;
    const cents = parseBRL(v);
    if (cents === null || cents < 0 || cents > 100_000) {
      ctx.addIssue({ code: "custom", message });
      return z.NEVER;
    }
    return cents;
  });

const orderSettingsSchema = linkSettingsSchema.extend({
  pickup: z.boolean(),
  delivery: z.boolean(),
  deliveryFee: money("Taxa de entrega inválida. Ex.: 8,00"),
  deliveryArea: z
    .string()
    .trim()
    .max(300, "Use no máximo 300 letras na observação da entrega.")
    .transform((v) => v || null),
  minOrder: money("Pedido mínimo inválido. Ex.: 30,00"),
  maxPerSlot: z
    .number()
    .int()
    .min(1, "O limite por horário precisa ser pelo menos 1.")
    .max(500, "Limite por horário muito alto.")
    .nullable(),
  products: z
    .array(
      z.object({
        id: z.string(),
        online: z.boolean(),
        description: z
          .string()
          .trim()
          .max(140, "Use no máximo 140 letras na descrição do produto.")
          .transform((v) => v || null),
      }),
    )
    .max(200),
});

export type OrderSettingsInput = z.input<typeof orderSettingsSchema>;

export async function saveOrderSettings(db: Db, actor: Actor, input: OrderSettingsInput) {
  assertCan(actor, "settings.edit");
  const r = orderSettingsSchema.safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  const { products, deliveryFee, minOrder, ...rest } = r.data;
  const set = { ...rest, deliveryFeeCents: deliveryFee, minOrderCents: minOrder };
  if (set.enabled && !set.hours.some(Boolean)) throw new RuleError("Marque pelo menos um dia de funcionamento.");
  if (!set.pickup && !set.delivery) throw new RuleError("Escolha retirada, entrega ou as duas.");
  try {
    await db.transaction(async (tx) => {
      const [store] = await tx.select({ segment: stores.segment }).from(stores).where(eq(stores.id, actor.storeId));
      if (!store || SEGMENT_INFO[store.segment].flow !== "pedidos") {
        throw new RuleError("Os pedidos online são para lojas que trabalham com Pedidos.");
      }
      const all = await tx
        .select()
        .from(services)
        .where(and(eq(services.storeId, actor.storeId), eq(services.active, true)));
      const byId = new Map(products.map((p) => [p.id, p]));
      if (set.enabled && !all.some((s) => byId.get(s.id)?.online)) {
        throw new RuleError("Escolha pelo menos um produto para o cardápio.");
      }
      for (const s of all) {
        const p = byId.get(s.id);
        if (p && (p.online !== s.onlineBooking || p.description !== s.description)) {
          await tx.update(services).set({ onlineBooking: p.online, description: p.description }).where(eq(services.id, s.id));
        }
      }
      await tx
        .insert(bookingSettings)
        .values({ ...set, storeId: actor.storeId })
        .onConflictDoUpdate({ target: bookingSettings.storeId, set: { ...set, updatedAt: new Date() } });
      await audit(tx, {
        storeId: actor.storeId,
        userId: actor.userId,
        action: "online_orders.settings",
        entity: "store",
        entityId: actor.storeId,
        data: { enabled: set.enabled, slug: set.slug, autoConfirm: set.autoConfirm, delivery: set.delivery },
      });
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new RuleError("Este endereço já é de outra loja. Escolha outro.");
    throw err;
  }
}

/** "Acabou hoje": o produto some do link só para os pedidos de hoje e volta sozinho amanhã. */
export async function setSoldOut(db: Db, actor: Actor, serviceId: string, soldOut: boolean) {
  assertCan(actor, "orders.edit");
  const done = await db
    .update(services)
    .set({ soldOutOn: soldOut ? localDay() : null })
    .where(and(eq(services.id, serviceId), eq(services.storeId, actor.storeId)))
    .returning({ id: services.id });
  if (!done.length) throw new RuleError("Produto não encontrado.");
}

/* ---------------------------------------------------------------------------
 * Página pública
 * ------------------------------------------------------------------------- */

const onMenu = (storeId: string) =>
  and(eq(services.storeId, storeId), eq(services.active, true), eq(services.onlineBooking, true));

export async function orderMenu(db: Reader, storeId: string) {
  return db
    .select({
      id: services.id,
      name: services.name,
      priceCents: services.priceCents,
      description: services.description,
      soldOutOn: services.soldOutOn,
      photoId: productPhotos.id,
    })
    .from(services)
    .leftJoin(productPhotos, eq(productPhotos.serviceId, services.id))
    .where(onMenu(storeId))
    .orderBy(asc(services.sortOrder), asc(services.name));
}

/** Horários de retirada ou entrega ainda disponíveis, por dia. */
export async function orderTimes(
  db: Reader,
  store: OrderStore,
  opts: { from?: string; to?: string; now?: Date } = {},
): Promise<Array<{ day: string; times: string[] }>> {
  const { settings } = store;
  const now = opts.now ?? new Date();
  const from = opts.from ?? localDay(now);
  const to = opts.to ?? addDays(from, settings.maxDays);
  const [taken, closures] = await Promise.all([
    settings.maxPerSlot === null
      ? []
      : db
          .select({ at: orders.scheduledFor })
          .from(orders)
          .where(
            and(
              eq(orders.storeId, store.id),
              gte(orders.scheduledFor, dayRange(from).start),
              lt(orders.scheduledFor, dayRange(to).end),
              inArray(orders.status, [...ACTIVE, "done"]),
            ),
          ),
    db
      .select({ startDay: bookingClosures.startDay, endDay: bookingClosures.endDay })
      .from(bookingClosures)
      .where(and(eq(bookingClosures.storeId, store.id), gte(bookingClosures.endDay, from))),
  ]);
  const takenMin = new Map<string, number[]>();
  for (const t of taken) {
    const day = localDay(t.at);
    takenMin.set(day, [...(takenMin.get(day) ?? []), minutesOfDay(t.at)]);
  }
  const first = now.getTime() + settings.minNoticeMin * 60_000;
  const days: Array<{ day: string; times: string[] }> = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const closed = closures.some((c) => c.startDay <= day && c.endDay >= day);
    const list = takenMin.get(day) ?? [];
    const starts = freeStarts({
      hours: closed ? null : (settings.hours[weekdayOf(day)] ?? null),
      // Retirar ou entregar não ocupa a agenda: basta começar antes de fechar.
      durationMin: 1,
      slotMin: settings.slotMin,
      busy: [],
      earliest: Math.ceil((first - dayRange(day).start.getTime()) / 60_000),
    }).filter(
      (t) => settings.maxPerSlot === null || list.filter((m) => m >= t && m < t + settings.slotMin).length < settings.maxPerSlot,
    );
    days.push({ day, times: starts.map(toTime) });
  }
  return days;
}

const onlineOrderSchema = z.object({
  items: z
    .array(z.object({ serviceId: z.string().min(1), quantity: z.number().int().min(1).max(50, "Para mais de 50 unidades, fale com a loja.") }))
    .min(1, "Escolha pelo menos um item.")
    .max(30, "Para pedidos maiores, fale com a loja."),
  /** Total que o cliente viu na tela: se o preço mudou nesse meio tempo, ele precisa saber. */
  expectedTotalCents: z.number().int(),
  fulfillment: z.enum(["pickup", "delivery"], { error: "Escolha retirada ou entrega." }),
  address: z
    .string()
    .trim()
    .max(200, "Endereço muito longo.")
    .optional()
    .transform((v) => v || null),
  day: z.string().refine(isDay, "Escolha o dia."),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Escolha o horário."),
  ...contactFields,
});

export type OnlineOrderInput = z.input<typeof onlineOrderSchema>;

/** Pedido feito pelo próprio cliente, sem login. Preço, cardápio e horário são conferidos aqui, com a loja travada. */
export async function createOnlineOrder(
  db: Db,
  store: OrderStore,
  input: OnlineOrderInput,
  meta: { ip: string | null; now?: Date },
) {
  const now = meta.now ?? new Date();
  const { settings } = store;
  const r = onlineOrderSchema.safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  const data = r.data;
  if (!settings[data.fulfillment]) {
    throw new RuleError(data.fulfillment === "delivery" ? "Esta loja não faz entrega pelo link." : "Esta loja só trabalha com entrega pelo link.");
  }
  if (data.fulfillment === "delivery" && (!data.address || data.address.length < 8)) {
    throw new RuleError("Informe o endereço completo: rua, número e bairro.");
  }
  if (meta.ip && (await hitLimit(db, `order:${hash(`${store.id}:${meta.ip}`)}`, MAX_PER_IP_HOUR, 3_600_000, now))) {
    throw new RuleError("Muitos pedidos em pouco tempo. Aguarde um pouco ou fale com a loja.");
  }
  const today = localDay(now);
  if (data.day < today || data.day > addDays(today, settings.maxDays)) {
    throw new RuleError("Esta data não está disponível. Escolha outra.");
  }

  return db.transaction(async (tx) => {
    await lockStore(tx, store.id);
    const [open] = await orderTimes(tx, store, { from: data.day, to: data.day, now });
    if (!open.times.some((t) => toMinutes(t) === toMinutes(data.time))) {
      throw new RuleError("Este horário não está mais disponível. Escolha outro.");
    }

    const quantities = new Map<string, number>();
    for (const i of data.items) quantities.set(i.serviceId, (quantities.get(i.serviceId) ?? 0) + i.quantity);
    const menu = await tx
      .select()
      .from(services)
      .where(and(onMenu(store.id), inArray(services.id, [...quantities.keys()])));
    if (menu.length !== quantities.size) throw new RuleError("Um dos itens saiu do cardápio. Atualize a página.");
    const gone = menu.find((s) => s.soldOutOn === data.day);
    if (gone) throw new RuleError(`${gone.name} acabou por hoje. Tire do pedido ou escolha outro dia.`);

    const byId = new Map(menu.map((s) => [s.id, s]));
    const lines = [...quantities].map(([id, quantity], position) => {
      const s = byId.get(id)!;
      return {
        serviceId: s.id,
        description: s.name,
        unitPriceCents: s.priceCents,
        quantity,
        totalCents: s.priceCents * quantity,
        position,
        storeId: store.id,
      };
    });
    const itemsTotal = lines.reduce((n, l) => n + l.totalCents, 0);
    if (itemsTotal < settings.minOrderCents) {
      throw new RuleError(`O pedido mínimo é de ${formatBRL(settings.minOrderCents)} em produtos.`);
    }
    const fee = data.fulfillment === "delivery" ? settings.deliveryFeeCents : 0;
    if (itemsTotal + fee !== data.expectedTotalCents) {
      throw new RuleError("Os preços mudaram enquanto você escolhia. Atualize a página para ver o valor certo.");
    }

    const { customer, note } = await customerFromLink(tx, store.id, data);
    const [pending] = await tx
      .select({ n: count() })
      .from(orders)
      .where(
        and(
          eq(orders.storeId, store.id),
          eq(orders.customerId, customer.id),
          eq(orders.source, "online"),
          inArray(orders.status, ACTIVE),
          gt(orders.scheduledFor, now),
        ),
      );
    if (pending.n >= MAX_OPEN_ORDERS) {
      throw new RuleError(`Este telefone já tem ${MAX_OPEN_ORDERS} pedidos em aberto. Para pedir mais, fale com a loja.`);
    }

    const token = newToken();
    const [order] = await tx
      .insert(orders)
      .values({
        storeId: store.id,
        customerId: customer.id,
        fulfillment: data.fulfillment,
        address: data.fulfillment === "delivery" ? data.address : null,
        deliveryFeeCents: fee,
        scheduledFor: localDateTime(data.day, data.time),
        totalCents: itemsTotal + fee,
        notes: [data.notes, note].filter(Boolean).join("\n") || null,
        source: "online",
        awaitingApproval: !settings.autoConfirm,
        publicTokenHash: hash(token),
      })
      .returning({ id: orders.id });
    await tx.insert(orderItems).values(lines.map((l) => ({ ...l, orderId: order.id })));
    return { id: order.id, token };
  });
}

/** O pedido do cliente, pelo código que só ele recebeu. */
export async function findOnlineOrder(db: Reader, storeId: string, token: string) {
  if (!token || token.length > 100) return null;
  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.storeId, storeId), eq(orders.publicTokenHash, hash(token))));
  if (!order) return null;
  const items = await db
    .select({ description: orderItems.description, quantity: orderItems.quantity, totalCents: orderItems.totalCents })
    .from(orderItems)
    .where(eq(orderItems.orderId, order.id))
    .orderBy(asc(orderItems.position));
  return { order, items };
}

/** O cliente cancela sozinho só enquanto a loja não começou a preparar. */
export async function cancelOnlineOrder(db: Db, storeId: string, token: string) {
  return db.transaction(async (tx) => {
    const row = await findOnlineOrder(tx, storeId, token);
    if (!row) throw new RuleError("Pedido não encontrado.");
    const done = await tx
      .update(orders)
      .set({ status: "canceled", awaitingApproval: false })
      .where(and(eq(orders.id, row.order.id), eq(orders.status, "received")))
      .returning({ id: orders.id });
    if (!done.length) throw new RuleError("A loja já começou este pedido ou ele foi encerrado. Fale com a loja.");
    await audit(tx, {
      storeId,
      userId: null,
      action: "order.cancel_online",
      entity: "order",
      entityId: row.order.id,
      data: { totalCents: row.order.totalCents },
    });
    return row.order.id;
  });
}

/* ---------------------------------------------------------------------------
 * Para a equipe: o que chegou pelo link
 * ------------------------------------------------------------------------- */

export async function acceptOrder(db: Db, actor: Actor, id: string) {
  assertCan(actor, "orders.edit");
  const done = await db
    .update(orders)
    .set({ awaitingApproval: false })
    .where(and(eq(orders.id, id), eq(orders.storeId, actor.storeId), eq(orders.awaitingApproval, true), eq(orders.status, "received")))
    .returning({ id: orders.id });
  if (!done.length) throw new RuleError("Este pedido já foi respondido ou o cliente cancelou.");
}

/** Pedidos do link esperando resposta, de qualquer dia. Os de hoje que já passaram da hora continuam aparecendo. */
export async function ordersAwaiting(db: Reader, storeId: string, now: Date = new Date()) {
  return db
    .select({
      order: orders,
      customerName: customers.name,
      customerPhone: customers.phone,
      items: sql<string>`(select string_agg(${orderItems.quantity} || '× ' || ${orderItems.description}, ', ' order by ${orderItems.position}) from ${orderItems} where ${orderItems.orderId} = ${orders.id})`,
    })
    .from(orders)
    .innerJoin(customers, eq(customers.id, orders.customerId))
    .where(and(eq(orders.storeId, storeId), eq(orders.awaitingApproval, true), gte(orders.scheduledFor, dayRange(localDay(now)).start)))
    .orderBy(asc(orders.scheduledFor))
    .limit(50);
}

export async function countOrdersAwaiting(db: Reader, storeId: string, now: Date = new Date()) {
  const [r] = await db
    .select({ n: count() })
    .from(orders)
    .where(and(eq(orders.storeId, storeId), eq(orders.awaitingApproval, true), gte(orders.scheduledFor, dayRange(localDay(now)).start)));
  return r.n;
}
