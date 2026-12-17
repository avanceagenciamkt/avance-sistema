import "server-only";
import { and, asc, desc, eq, inArray, isNull, like, or, sql } from "drizzle-orm";
import { z } from "zod";
import { isValidPhone, normalizePhone } from "@/lib/phone";
import { localDay } from "@/lib/dates";
import { searchKey, titleCaseName } from "@/lib/text";
import { audit } from "@/server/audit";
import type { Db } from "@/server/db/client";
import { customers, loyaltyEvents, saleItems, sales } from "@/server/db/schema";
import { assertCan, isUniqueViolation, RuleError, type Actor } from "@/server/errors";

export const customerSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome do cliente.").max(80, "Use no máximo 80 caracteres."),
  phone: z
    .string()
    .optional()
    .transform((v) => normalizePhone(v))
    .refine((v) => v === null || isValidPhone(v), "Telefone inválido. Use DDD + número, ex.: (11) 98765-4321."),
  birthday: z
    .string()
    .optional()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))), "Data inválida.")
    .refine((v) => v === null || (v >= "1900-01-01" && v <= localDay()), "Data de aniversário inválida."),
  notes: z
    .string()
    .optional()
    .transform((v) => v?.trim() || null)
    .refine((v) => v === null || v.length <= 500, "Use no máximo 500 caracteres."),
  marketingConsent: z.boolean().default(false),
});

export type CustomerInput = z.input<typeof customerSchema>;

function parse(input: CustomerInput) {
  const r = customerSchema.safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  return r.data;
}

async function findByPhone(db: Pick<Db, "select">, storeId: string, phone: string, exceptId?: string) {
  const [row] = await db
    .select({ id: customers.id, name: customers.name })
    .from(customers)
    .where(and(eq(customers.storeId, storeId), eq(customers.phone, phone), isNull(customers.deletedAt)))
    .limit(2);
  return row && row.id !== exceptId ? row : null;
}

function duplicatePhone(name: string) {
  return new RuleError(`Já existe um cliente com este telefone: ${name}.`);
}

export async function createCustomer(db: Db, actor: Actor, input: CustomerInput) {
  assertCan(actor, "customers.edit");
  const data = parse(input);
  const name = titleCaseName(data.name);
  if (data.phone) {
    const dup = await findByPhone(db, actor.storeId, data.phone);
    if (dup) throw duplicatePhone(dup.name);
  }
  try {
    const [row] = await db
      .insert(customers)
      .values({ ...data, name, searchName: searchKey(name), storeId: actor.storeId })
      .returning();
    return row;
  } catch (err) {
    if (isUniqueViolation(err, "customers_store_phone_uq")) throw duplicatePhone("outro cadastro");
    throw err;
  }
}

export async function updateCustomer(db: Db, actor: Actor, id: string, input: CustomerInput) {
  assertCan(actor, "customers.edit");
  const data = parse(input);
  const name = titleCaseName(data.name);
  if (data.phone) {
    const dup = await findByPhone(db, actor.storeId, data.phone, id);
    if (dup) throw duplicatePhone(dup.name);
  }
  const [row] = await db
    .update(customers)
    .set({ ...data, name, searchName: searchKey(name) })
    .where(and(eq(customers.id, id), eq(customers.storeId, actor.storeId), isNull(customers.deletedAt)))
    .returning();
  if (!row) throw new RuleError("Cliente não encontrado.");
  return row;
}

/**
 * Exclui o cliente: apaga os dados pessoais (LGPD) e mantém as vendas no faturamento,
 * sem nome. Não dá para desfazer.
 */
export async function deleteCustomer(db: Db, actor: Actor, id: string) {
  assertCan(actor, "customers.delete");
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(customers)
      .set({
        name: "Cliente excluído",
        searchName: "",
        phone: null,
        birthday: null,
        notes: null,
        marketingConsent: false,
        deletedAt: new Date(),
      })
      .where(and(eq(customers.id, id), eq(customers.storeId, actor.storeId), isNull(customers.deletedAt)))
      .returning({ id: customers.id, stamps: customers.stamps });
    if (!row) throw new RuleError("Cliente não encontrado.");
    await audit(tx, {
      storeId: actor.storeId,
      userId: actor.userId,
      action: "customer.delete",
      entity: "customer",
      entityId: id,
      data: { stampsLost: row.stamps },
    });
  });
}

export async function getCustomer(db: Db, storeId: string, id: string) {
  const [row] = await db
    .select()
    .from(customers)
    .where(and(eq(customers.id, id), eq(customers.storeId, storeId), isNull(customers.deletedAt)))
    .limit(1);
  return row ?? null;
}

/** Busca por nome (sem acento) ou por parte do telefone. Sem termo: os mais recentes. */
export async function searchCustomers(db: Db, storeId: string, q: string, limit = 20) {
  const digits = q.replace(/\D/g, "");
  const key = searchKey(q);
  const base = and(eq(customers.storeId, storeId), isNull(customers.deletedAt));
  let where = base;
  if (digits.length >= 3 && digits.length === q.replace(/[\s().-]/g, "").length) {
    where = and(base, like(customers.phone, `%${digits}%`));
  } else if (key) {
    const escaped = key.replace(/[\\%_]/g, (c) => `\\${c}`);
    where = and(
      base,
      or(like(customers.searchName, `${escaped}%`), like(customers.searchName, `% ${escaped}%`)),
    );
  }
  return db
    .select()
    .from(customers)
    .where(where)
    .orderBy(sql`${customers.lastVisitAt} desc nulls last`, asc(customers.searchName))
    .limit(limit);
}

/** Vendas e movimentos do cartão de um cliente, do mais novo para o mais antigo. */
export async function customerHistory(db: Db, storeId: string, customerId: string, limit = 50) {
  const salesRows = await db
    .select()
    .from(sales)
    .where(and(eq(sales.storeId, storeId), eq(sales.customerId, customerId)))
    .orderBy(desc(sales.occurredAt))
    .limit(limit);
  const items = salesRows.length
    ? await db
        .select({ saleId: saleItems.saleId, description: saleItems.description, quantity: saleItems.quantity })
        .from(saleItems)
        .where(
          and(
            eq(saleItems.storeId, storeId),
            inArray(saleItems.saleId, salesRows.map((s) => s.id)),
          ),
        )
        .orderBy(asc(saleItems.position))
    : [];
  const events = await db
    .select()
    .from(loyaltyEvents)
    .where(and(eq(loyaltyEvents.storeId, storeId), eq(loyaltyEvents.customerId, customerId)))
    .orderBy(desc(loyaltyEvents.createdAt))
    .limit(limit);
  return {
    sales: salesRows.map((s) => ({ ...s, items: items.filter((i) => i.saleId === s.id) })),
    loyalty: events,
  };
}
