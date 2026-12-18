import "server-only";
import { and, asc, eq, gte, inArray, isNull, lt } from "drizzle-orm";
import { z } from "zod";
import { dayRange, isDay, localDateTime, localDay } from "@/lib/dates";
import { parseBRL } from "@/lib/money";
import { audit } from "@/server/audit";
import type { Db } from "@/server/db/client";
import { customers, orderItems, orders, PAYMENT_METHODS, type OrderStatus } from "@/server/db/schema";
import { assertCan, RuleError, type Actor } from "@/server/errors";
import { insertSale, itemSchema, resolveLines, type SaleResult } from "@/server/sales";

const ACTIVE: OrderStatus[] = ["received", "preparing", "ready"];

/** Próximo passo de cada situação no quadro de pedidos. */
export const NEXT_STATUS: Partial<Record<OrderStatus, "preparing" | "ready">> = {
  received: "preparing",
  preparing: "ready",
};

const orderSchema = z
  .object({
    customerId: z.string().min(1, "Escolha o cliente."),
    items: z.array(itemSchema).min(1, "Adicione pelo menos um item.").max(30),
    fulfillment: z.enum(["pickup", "delivery"], { error: "Escolha retirada ou entrega." }),
    address: z
      .string()
      .optional()
      .transform((v) => v?.trim() || null),
    deliveryFee: z.string().optional(),
    day: z.string().refine(isDay, "Data inválida."),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Horário inválido."),
    notes: z
      .string()
      .optional()
      .transform((v) => v?.trim() || null)
      .refine((v) => v === null || v.length <= 300, "Use no máximo 300 caracteres na observação."),
  })
  .superRefine((o, ctx) => {
    if (o.fulfillment === "delivery" && (!o.address || o.address.length < 5)) {
      ctx.addIssue({ code: "custom", message: "Informe o endereço de entrega.", path: ["address"] });
    }
    if (o.address && o.address.length > 200) {
      ctx.addIssue({ code: "custom", message: "Endereço muito longo.", path: ["address"] });
    }
  });

export type OrderInput = z.input<typeof orderSchema>;

export async function createOrder(db: Db, actor: Actor, input: OrderInput) {
  assertCan(actor, "orders.edit");
  const r = orderSchema.safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  const data = r.data;
  if (data.day < localDay()) throw new RuleError("A data do pedido já passou.");

  let feeCents = 0;
  if (data.fulfillment === "delivery" && data.deliveryFee?.trim()) {
    const fee = parseBRL(data.deliveryFee);
    if (fee === null || fee > 100_000) throw new RuleError("Taxa de entrega inválida. Ex.: 8,00");
    feeCents = fee;
  }

  return db.transaction(async (tx) => {
    const [c] = await tx
      .select({ id: customers.id })
      .from(customers)
      .where(and(eq(customers.id, data.customerId), eq(customers.storeId, actor.storeId), isNull(customers.deletedAt)));
    if (!c) throw new RuleError("Cliente não encontrado.");

    const lines = await resolveLines(tx, actor.storeId, data.items);
    const itemsTotal = lines.reduce((n, l) => n + l.unitPriceCents * l.quantity, 0);
    const [order] = await tx
      .insert(orders)
      .values({
        storeId: actor.storeId,
        customerId: data.customerId,
        fulfillment: data.fulfillment,
        address: data.fulfillment === "delivery" ? data.address : null,
        deliveryFeeCents: feeCents,
        scheduledFor: localDateTime(data.day, data.time),
        totalCents: itemsTotal + feeCents,
        notes: data.notes,
        createdBy: actor.userId,
      })
      .returning();
    await tx.insert(orderItems).values(
      lines.map((l, position) => ({ ...l, position, storeId: actor.storeId, orderId: order.id, totalCents: l.unitPriceCents * l.quantity })),
    );
    return order;
  });
}

export async function setOrderStatus(db: Db, actor: Actor, id: string, status: "preparing" | "ready" | "canceled") {
  assertCan(actor, "orders.edit");
  return db.transaction(async (tx) => {
    const [o] = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.id, id), eq(orders.storeId, actor.storeId)))
      .for("update");
    if (!o) throw new RuleError("Pedido não encontrado.");
    if (!ACTIVE.includes(o.status)) throw new RuleError("Este pedido já foi encerrado.");
    if (status !== "canceled" && NEXT_STATUS[o.status] !== status) {
      throw new RuleError("O pedido mudou de situação. Recarregue a tela.");
    }
    // Mexer no pedido (preparar ou cancelar) já responde ao cliente do link.
    const [row] = await tx.update(orders).set({ status, awaitingApproval: false }).where(eq(orders.id, id)).returning();
    if (status === "canceled") {
      await audit(tx, {
        storeId: actor.storeId,
        userId: actor.userId,
        action: "order.cancel",
        entity: "order",
        entityId: id,
        data: { totalCents: o.totalCents },
      });
    }
    return row;
  });
}

const completeSchema = z.object({
  paymentMethod: z.enum(PAYMENT_METHODS, { error: "Escolha a forma de pagamento." }),
  giveStamp: z.boolean(),
});

/** Entrega o pedido e recebe: gera a venda com os itens e a taxa de entrega, na mesma transação. */
export async function completeOrder(
  db: Db,
  actor: Actor,
  id: string,
  input: z.input<typeof completeSchema>,
): Promise<SaleResult> {
  assertCan(actor, "orders.edit");
  assertCan(actor, "sales.create");
  const r = completeSchema.safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  return db.transaction(async (tx) => {
    const [o] = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.id, id), eq(orders.storeId, actor.storeId)))
      .for("update");
    if (!o) throw new RuleError("Pedido não encontrado.");
    if (o.status === "done") throw new RuleError("Este pedido já foi entregue.");
    if (o.status === "canceled") throw new RuleError("Este pedido foi cancelado.");
    const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, o.id)).orderBy(asc(orderItems.position));
    const lines = items.map((i) => ({
      serviceId: i.serviceId,
      description: i.description,
      unitPriceCents: i.unitPriceCents,
      quantity: i.quantity,
    }));
    if (o.deliveryFeeCents > 0) {
      lines.push({ serviceId: null, description: "Taxa de entrega", unitPriceCents: o.deliveryFeeCents, quantity: 1 });
    }
    const sale = await insertSale(tx, actor, {
      customerId: o.customerId,
      lines,
      paymentMethod: r.data.paymentMethod,
      giveStamp: r.data.giveStamp,
    });
    await tx.update(orders).set({ status: "done", awaitingApproval: false, saleId: sale.saleId }).where(eq(orders.id, id));
    return sale;
  });
}

/** Pedidos marcados para um dia, com cliente e itens. */
export async function ordersOfDay(db: Pick<Db, "select">, storeId: string, day: string) {
  const { start, end } = dayRange(day);
  const rows = await db
    .select({ order: orders, customerName: customers.name, customerPhone: customers.phone })
    .from(orders)
    .innerJoin(customers, eq(customers.id, orders.customerId))
    .where(and(eq(orders.storeId, storeId), gte(orders.scheduledFor, start), lt(orders.scheduledFor, end)))
    .orderBy(asc(orders.scheduledFor));
  const items = rows.length
    ? await db
        .select({
          orderId: orderItems.orderId,
          description: orderItems.description,
          quantity: orderItems.quantity,
          totalCents: orderItems.totalCents,
        })
        .from(orderItems)
        .where(and(eq(orderItems.storeId, storeId), inArray(orderItems.orderId, rows.map((r) => r.order.id))))
        .orderBy(asc(orderItems.position))
    : [];
  return rows.map((r) => ({ ...r, items: items.filter((i) => i.orderId === r.order.id) }));
}
