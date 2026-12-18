import "server-only";
import { and, asc, eq, gt, gte, inArray, isNull, lt, ne } from "drizzle-orm";
import { z } from "zod";
import { dayRange, formatTime, isDay, localDateTime, localDay } from "@/lib/dates";
import { audit } from "@/server/audit";
import type { Db } from "@/server/db/client";
import {
  appointments,
  customers,
  PAYMENT_METHODS,
  professionals,
  services,
  stores,
  type AppointmentStatus,
} from "@/server/db/schema";
import { assertCan, RuleError, type Actor } from "@/server/errors";
import { insertSale, type SaleResult, type Tx } from "@/server/sales";

/** Status que ocupam o horário (cancelado e falta liberam). */
export const BLOCKING: AppointmentStatus[] = ["scheduled", "confirmed", "done"];
const OPEN: AppointmentStatus[] = ["scheduled", "confirmed"];

const appointmentSchema = z.object({
  customerId: z.string().min(1, "Escolha o cliente."),
  serviceId: z.string().min(1, "Escolha o serviço."),
  professionalId: z.string().min(1).nullable(),
  day: z.string().refine(isDay, "Data inválida."),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Horário inválido."),
  durationMin: z
    .number()
    .int()
    .min(5, "Duração mínima de 5 minutos.")
    .max(600, "Duração máxima de 10 horas.")
    .nullable()
    .optional(),
  notes: z
    .string()
    .optional()
    .transform((v) => v?.trim() || null)
    .refine((v) => v === null || v.length <= 300, "Use no máximo 300 caracteres na observação."),
});

export type AppointmentInput = z.input<typeof appointmentSchema>;

function parse(input: AppointmentInput) {
  const r = appointmentSchema.safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  return r.data;
}

/** Trava a loja durante a gravação: dois agendamentos simultâneos não passam pelo mesmo horário. */
export async function lockStore(tx: Tx, storeId: string) {
  const [s] = await tx.select({ id: stores.id }).from(stores).where(eq(stores.id, storeId)).for("update");
  if (!s) throw new RuleError("Loja não encontrada.");
}

async function prepare(tx: Tx, actor: Actor, data: ReturnType<typeof parse>) {
  const [service] = await tx
    .select()
    .from(services)
    .where(and(eq(services.id, data.serviceId), eq(services.storeId, actor.storeId), eq(services.active, true)));
  if (!service) throw new RuleError("Serviço não encontrado ou desativado.");

  const active = await tx
    .select({ id: professionals.id, name: professionals.name })
    .from(professionals)
    .where(and(eq(professionals.storeId, actor.storeId), eq(professionals.active, true)));
  if (data.professionalId) {
    if (!active.some((p) => p.id === data.professionalId)) throw new RuleError("Profissional não encontrado.");
  } else if (active.length) {
    throw new RuleError("Escolha o profissional.");
  }

  const startsAt = localDateTime(data.day, data.time);
  if (data.day < localDay()) throw new RuleError("Não é possível agendar em uma data que já passou.");
  const duration = data.durationMin ?? service.durationMin ?? 30;
  const endsAt = new Date(startsAt.getTime() + duration * 60_000);
  return { service, startsAt, endsAt, professionals: active };
}

async function assertFree(
  tx: Tx,
  storeId: string,
  professionalId: string | null,
  startsAt: Date,
  endsAt: Date,
  exceptId?: string,
) {
  const [hit] = await tx
    .select({ startsAt: appointments.startsAt, customer: customers.name })
    .from(appointments)
    .innerJoin(customers, eq(customers.id, appointments.customerId))
    .where(
      and(
        eq(appointments.storeId, storeId),
        lt(appointments.startsAt, endsAt),
        gt(appointments.endsAt, startsAt),
        inArray(appointments.status, BLOCKING),
        professionalId ? eq(appointments.professionalId, professionalId) : isNull(appointments.professionalId),
        exceptId ? ne(appointments.id, exceptId) : undefined,
      ),
    )
    .limit(1);
  if (hit) {
    throw new RuleError(`Horário ocupado: ${hit.customer} às ${formatTime(hit.startsAt)}. Escolha outro horário.`);
  }
}

export async function createAppointment(db: Db, actor: Actor, input: AppointmentInput) {
  assertCan(actor, "agenda.edit");
  const data = parse(input);
  return db.transaction(async (tx) => {
    await lockStore(tx, actor.storeId);
    const [c] = await tx
      .select({ id: customers.id })
      .from(customers)
      .where(and(eq(customers.id, data.customerId), eq(customers.storeId, actor.storeId), isNull(customers.deletedAt)));
    if (!c) throw new RuleError("Cliente não encontrado.");
    const { service, startsAt, endsAt } = await prepare(tx, actor, data);
    await assertFree(tx, actor.storeId, data.professionalId, startsAt, endsAt);
    const [row] = await tx
      .insert(appointments)
      .values({
        storeId: actor.storeId,
        customerId: data.customerId,
        professionalId: data.professionalId,
        serviceId: service.id,
        serviceName: service.name,
        priceCents: service.priceCents,
        startsAt,
        endsAt,
        notes: data.notes,
        createdBy: actor.userId,
      })
      .returning();
    return row;
  });
}

/** Remarca: muda serviço, profissional, data, hora ou observação de um agendamento em aberto. */
export async function updateAppointment(db: Db, actor: Actor, id: string, input: AppointmentInput) {
  assertCan(actor, "agenda.edit");
  const data = parse(input);
  return db.transaction(async (tx) => {
    await lockStore(tx, actor.storeId);
    const [current] = await tx
      .select()
      .from(appointments)
      .where(and(eq(appointments.id, id), eq(appointments.storeId, actor.storeId)));
    if (!current) throw new RuleError("Agendamento não encontrado.");
    if (!OPEN.includes(current.status)) throw new RuleError("Só dá para remarcar agendamentos em aberto.");
    if (current.customerId !== data.customerId) throw new RuleError("Para trocar o cliente, cancele e agende de novo.");
    const { service, startsAt, endsAt } = await prepare(tx, actor, data);
    await assertFree(tx, actor.storeId, data.professionalId, startsAt, endsAt, id);
    const moved = current.startsAt.getTime() !== startsAt.getTime();
    const [row] = await tx
      .update(appointments)
      .set({
        professionalId: data.professionalId,
        serviceId: service.id,
        serviceName: service.name,
        priceCents: service.priceCents,
        startsAt,
        endsAt,
        notes: data.notes,
        // Mudou o horário: precisa confirmar de novo com o cliente.
        status: moved ? "scheduled" : current.status,
        // A loja mexeu no horário: já respondeu ao pedido feito pelo link.
        awaitingApproval: false,
      })
      .where(eq(appointments.id, id))
      .returning();
    return row;
  });
}

export async function setAppointmentStatus(
  db: Db,
  actor: Actor,
  id: string,
  status: "confirmed" | "canceled" | "no_show",
) {
  assertCan(actor, "agenda.edit");
  if (!["confirmed", "canceled", "no_show"].includes(status)) throw new RuleError("Situação inválida.");
  return db.transaction(async (tx) => {
    const [a] = await tx
      .select()
      .from(appointments)
      .where(and(eq(appointments.id, id), eq(appointments.storeId, actor.storeId)))
      .for("update");
    if (!a) throw new RuleError("Agendamento não encontrado.");
    if (!OPEN.includes(a.status)) throw new RuleError("Este agendamento já foi encerrado.");
    if (status === "confirmed" && a.status !== "scheduled") throw new RuleError("Este agendamento já está confirmado.");
    if (status === "no_show" && a.startsAt.getTime() > Date.now()) {
      throw new RuleError("Só dá para marcar falta depois do horário marcado.");
    }
    const [row] = await tx.update(appointments).set({ status, awaitingApproval: false }).where(eq(appointments.id, id)).returning();
    if (status !== "confirmed") {
      await audit(tx, {
        storeId: actor.storeId,
        userId: actor.userId,
        action: status === "canceled" ? "appointment.cancel" : "appointment.no_show",
        entity: "appointment",
        entityId: id,
        data: { startsAt: a.startsAt.toISOString(), service: a.serviceName },
      });
    }
    return row;
  });
}

const completeSchema = z.object({
  paymentMethod: z.enum(PAYMENT_METHODS, { error: "Escolha a forma de pagamento." }),
  giveStamp: z.boolean(),
});

/**
 * Conclui o atendimento: gera a venda com a data e hora do agendamento (não a de hoje),
 * com o profissional, o carimbo e o caixa aberto. Tudo na mesma transação.
 */
export async function completeAppointment(
  db: Db,
  actor: Actor,
  id: string,
  input: z.input<typeof completeSchema>,
): Promise<SaleResult> {
  assertCan(actor, "agenda.edit");
  assertCan(actor, "sales.create");
  const r = completeSchema.safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  return db.transaction(async (tx) => {
    const [a] = await tx
      .select()
      .from(appointments)
      .where(and(eq(appointments.id, id), eq(appointments.storeId, actor.storeId)))
      .for("update");
    if (!a) throw new RuleError("Agendamento não encontrado.");
    if (a.status === "done") throw new RuleError("Este atendimento já foi concluído.");
    if (!OPEN.includes(a.status)) throw new RuleError("Este agendamento foi cancelado ou marcado como falta.");
    if (localDay(a.startsAt) > localDay()) throw new RuleError("Não dá para concluir um atendimento de outro dia futuro.");

    const sale = await insertSale(tx, actor, {
      customerId: a.customerId,
      lines: [{ serviceId: a.serviceId, description: a.serviceName, unitPriceCents: a.priceCents, quantity: 1 }],
      paymentMethod: r.data.paymentMethod,
      giveStamp: r.data.giveStamp,
      occurredAt: a.startsAt,
      professionalId: a.professionalId,
    });
    await tx.update(appointments).set({ status: "done", saleId: sale.saleId, awaitingApproval: false }).where(eq(appointments.id, id));
    return sale;
  });
}

/** Agendamentos de um dia, com cliente e profissional. */
export async function appointmentsOfDay(db: Pick<Db, "select">, storeId: string, day: string) {
  const { start, end } = dayRange(day);
  return db
    .select({
      appointment: appointments,
      customerName: customers.name,
      customerPhone: customers.phone,
      customerStamps: customers.stamps,
      professionalName: professionals.name,
    })
    .from(appointments)
    .innerJoin(customers, eq(customers.id, appointments.customerId))
    .leftJoin(professionals, eq(professionals.id, appointments.professionalId))
    .where(and(eq(appointments.storeId, storeId), gte(appointments.startsAt, start), lt(appointments.startsAt, end)))
    .orderBy(asc(appointments.startsAt));
}
