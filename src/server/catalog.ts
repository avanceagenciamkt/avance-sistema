import "server-only";
import { and, asc, eq, max } from "drizzle-orm";
import { z } from "zod";
import { parseBRL } from "@/lib/money";
import { audit } from "@/server/audit";
import type { Db } from "@/server/db/client";
import { services, stores, type Segment } from "@/server/db/schema";
import { assertCan, RuleError, type Actor } from "@/server/errors";
import { AGENCY_TEMPLATES } from "@/server/agency-templates";

/** Sugestões iniciais por tipo de negócio. O dono ajusta nomes e preços em Ajustes. */
export const DEFAULT_SERVICES: Record<Segment, Array<{ name: string; priceCents: number; durationMin?: number }>> = {
  barbearia: [
    { name: "Corte", priceCents: 4000, durationMin: 30 },
    { name: "Barba", priceCents: 3000, durationMin: 20 },
    { name: "Corte + barba", priceCents: 6500, durationMin: 50 },
    { name: "Sobrancelha", priceCents: 1500, durationMin: 10 },
  ],
  salao: [
    { name: "Corte feminino", priceCents: 7000, durationMin: 60 },
    { name: "Escova", priceCents: 5000, durationMin: 45 },
    { name: "Manicure", priceCents: 3500, durationMin: 40 },
    { name: "Pedicure", priceCents: 4000, durationMin: 40 },
  ],
  assados: [
    { name: "Frango assado", priceCents: 5500 },
    { name: "Marmita", priceCents: 2200 },
    { name: "Costela (kg)", priceCents: 7990 },
    { name: "Farofa", priceCents: 1200 },
  ],
  agencia: AGENCY_TEMPLATES.map(({ name, priceCents }) => ({ name, priceCents })),
};

export async function listServices(db: Db, storeId: string, opts: { includeInactive?: boolean } = {}) {
  return db
    .select()
    .from(services)
    .where(opts.includeInactive ? eq(services.storeId, storeId) : and(eq(services.storeId, storeId), eq(services.active, true)))
    .orderBy(asc(services.sortOrder), asc(services.name));
}

const priceField = z
  .string()
  .transform((v, ctx) => {
    const cents = parseBRL(v);
    if (cents === null || cents < 0 || cents > 10_000_000) {
      ctx.addIssue({ code: "custom", message: "Preço inválido. Ex.: 45,00" });
      return z.NEVER;
    }
    return cents;
  });

export const serviceSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome.").max(60, "Use no máximo 60 caracteres."),
  price: priceField,
  durationMin: z
    .string()
    .optional()
    .transform((v) => (v ? Number(v) : null))
    .refine((v) => v === null || (Number.isInteger(v) && v >= 5 && v <= 600), "Duração entre 5 e 600 minutos."),
  active: z.boolean().default(true),
});

export type ServiceInput = z.input<typeof serviceSchema>;

function parseService(input: ServiceInput) {
  const r = serviceSchema.safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  return r.data;
}

export async function createService(db: Db, actor: Actor, input: ServiceInput) {
  assertCan(actor, "settings.edit");
  const d = parseService(input);
  const [{ last }] = await db
    .select({ last: max(services.sortOrder) })
    .from(services)
    .where(eq(services.storeId, actor.storeId));
  const [row] = await db
    .insert(services)
    .values({
      storeId: actor.storeId,
      name: d.name,
      priceCents: d.price,
      durationMin: d.durationMin,
      active: d.active,
      sortOrder: (last ?? 0) + 1,
    })
    .returning();
  return row;
}

export async function updateService(db: Db, actor: Actor, id: string, input: ServiceInput) {
  assertCan(actor, "settings.edit");
  const d = parseService(input);
  return db.transaction(async (tx) => {
    const [before] = await tx
      .select()
      .from(services)
      .where(and(eq(services.id, id), eq(services.storeId, actor.storeId)));
    if (!before) throw new RuleError("Serviço não encontrado.");
    const [row] = await tx
      .update(services)
      .set({ name: d.name, priceCents: d.price, durationMin: d.durationMin, active: d.active })
      .where(and(eq(services.id, id), eq(services.storeId, actor.storeId)))
      .returning();
    if (before.priceCents !== row.priceCents) {
      await audit(tx, {
        storeId: actor.storeId,
        userId: actor.userId,
        action: "service.price",
        entity: "service",
        entityId: id,
        data: { name: row.name, from: before.priceCents, to: row.priceCents },
      });
    }
    return row;
  });
}

export const loyaltySchema = z.object({
  enabled: z.boolean(),
  total: z.coerce
    .number({ error: "Informe a quantidade de carimbos." })
    .int("Use um número inteiro.")
    .min(3, "Use pelo menos 3 carimbos.")
    .max(30, "Use no máximo 30 carimbos."),
  reward: z.string().trim().min(2, "Descreva o brinde.").max(80, "Use no máximo 80 caracteres."),
});

export async function updateLoyaltySettings(db: Db, actor: Actor, input: z.input<typeof loyaltySchema>) {
  assertCan(actor, "settings.edit");
  const r = loyaltySchema.safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(stores)
      .set({ loyaltyEnabled: r.data.enabled, loyaltyTotal: r.data.total, loyaltyReward: r.data.reward })
      .where(eq(stores.id, actor.storeId))
      .returning();
    await audit(tx, {
      storeId: actor.storeId,
      userId: actor.userId,
      action: "loyalty.settings",
      entity: "store",
      entityId: actor.storeId,
      data: r.data,
    });
    return row;
  });
}
