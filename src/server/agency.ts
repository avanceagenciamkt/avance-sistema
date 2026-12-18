import "server-only";
import { and, asc, eq, gte, inArray, isNull, lt, lte, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { addDays, isDay, localDay, monthRange } from "@/lib/dates";
import { parseBRL } from "@/lib/money";
import { audit } from "@/server/audit";
import type { Db } from "@/server/db/client";
import {
  customers,
  deliverables,
  deliverableSteps,
  expenses,
  leads,
  PAYMENT_METHODS,
  professionals,
  projects,
  services,
  serviceSteps,
  type StepStatus,
} from "@/server/db/schema";
import { assertCan, RuleError, type Actor } from "@/server/errors";
import { insertSale, type Tx } from "@/server/sales";
import { AGENCY_TEMPLATES } from "@/server/agency-templates";

type Reader = Pick<Db, "select">;

/* ---------------------------------------------------------------------------
 * Modelos: serviços e etapas sugeridos para uma agência nova
 * ------------------------------------------------------------------------- */

/** Grava as etapas padrão dos serviços recém-criados de uma agência. */
export async function seedAgencySteps(tx: Tx, storeId: string, created: Array<{ id: string; name: string }>) {
  const rows = created.flatMap((s) => {
    const t = AGENCY_TEMPLATES.find((x) => x.name === s.name);
    return (t?.steps ?? []).map((st, position) => ({ storeId, serviceId: s.id, name: st.name, days: st.days, position }));
  });
  if (rows.length) await tx.insert(serviceSteps).values(rows);
}

/* ---------------------------------------------------------------------------
 * Campos comuns
 * ------------------------------------------------------------------------- */

const money = (label: string) =>
  z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (!v?.trim()) return 0;
      const cents = parseBRL(v);
      if (cents === null || cents > 100_000_000) {
        ctx.addIssue({ code: "custom", message: `${label} inválido. Ex.: 150,00` });
        return z.NEVER;
      }
      return cents;
    });

const stepName = z.string().trim().min(2, "Dê um nome à etapa.").max(60, "Nome da etapa: até 60 caracteres.");
const day = (msg: string) => z.string().refine(isDay, msg);
const optionalId = z
  .string()
  .nullable()
  .optional()
  .transform((v) => v || null);

async function assertProfessional(db: Reader, storeId: string, id: string | null) {
  if (!id) return;
  const [p] = await db
    .select({ id: professionals.id })
    .from(professionals)
    .where(and(eq(professionals.id, id), eq(professionals.storeId, storeId)));
  if (!p) throw new RuleError("Profissional não encontrado.");
}

/* ---------------------------------------------------------------------------
 * Etapas padrão de cada serviço (Ajustes)
 * ------------------------------------------------------------------------- */

const templateStepSchema = z.object({
  name: stepName,
  professionalId: optionalId,
  pay: money("Valor da etapa"),
  days: z.number().int().min(0, "Dias: de 0 a 90.").max(90, "Dias: de 0 a 90."),
});

export type TemplateStepInput = z.input<typeof templateStepSchema>;

export async function listServiceSteps(db: Reader, storeId: string) {
  return db
    .select()
    .from(serviceSteps)
    .where(eq(serviceSteps.storeId, storeId))
    .orderBy(asc(serviceSteps.serviceId), asc(serviceSteps.position));
}

/** Troca o processo padrão de um serviço. Projetos já criados não mudam. */
export async function saveServiceSteps(db: Db, actor: Actor, serviceId: string, input: TemplateStepInput[]) {
  assertCan(actor, "settings.edit");
  const r = z.array(templateStepSchema).max(20, "Use no máximo 20 etapas.").safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  return db.transaction(async (tx) => {
    const [svc] = await tx
      .select({ id: services.id, name: services.name })
      .from(services)
      .where(and(eq(services.id, serviceId), eq(services.storeId, actor.storeId)));
    if (!svc) throw new RuleError("Serviço não encontrado.");
    for (const s of r.data) await assertProfessional(tx, actor.storeId, s.professionalId);
    await tx.delete(serviceSteps).where(eq(serviceSteps.serviceId, serviceId));
    if (r.data.length) {
      await tx.insert(serviceSteps).values(
        r.data.map((s, position) => ({
          storeId: actor.storeId,
          serviceId,
          name: s.name,
          professionalId: s.professionalId,
          payCents: s.pay,
          days: s.days,
          position,
        })),
      );
    }
    await audit(tx, {
      storeId: actor.storeId,
      userId: actor.userId,
      action: "service.steps",
      entity: "service",
      entityId: serviceId,
      data: { service: svc.name, steps: r.data.map((s) => s.name) },
    });
  });
}

/* ---------------------------------------------------------------------------
 * Prazos
 * ------------------------------------------------------------------------- */

/**
 * Prazo de cada etapa contando de trás para frente a partir da entrega: a última vence no dia da entrega
 * e cada anterior termina antes de a seguinte começar. Nunca antes do início do projeto.
 */
export function scheduleSteps(days: number[], start: string, due: string): string[] {
  const out: string[] = new Array(days.length);
  let cursor = due;
  for (let i = days.length - 1; i >= 0; i--) {
    out[i] = cursor < start ? start : cursor;
    cursor = addDays(cursor, -Math.max(0, days[i]));
  }
  return out;
}

/** Datas de entrega distribuídas no período: com 4 entregas em 4 semanas, uma por semana. */
export function spreadDueDates(count: number, start: string, due: string): string[] {
  const span = Math.max(0, Math.round((Date.parse(due) - Date.parse(start)) / 86_400_000));
  return Array.from({ length: count }, (_, k) => addDays(start, Math.round((span * (k + 1)) / count)));
}

export type Punctuality = "done_on_time" | "done_late" | "late" | "due_soon" | "on_track";

/** Situação de um prazo. "due_soon": vence em até 2 dias. */
export function punctuality(dueDate: string, completedAt: Date | null, today: string = localDay()): Punctuality {
  if (completedAt) return localDay(completedAt) <= dueDate ? "done_on_time" : "done_late";
  if (dueDate < today) return "late";
  if (dueDate <= addDays(today, 2)) return "due_soon";
  return "on_track";
}

/* ---------------------------------------------------------------------------
 * Projetos
 * ------------------------------------------------------------------------- */

export const itemSchema = z.union([
  z.object({
    kind: z.literal("service"),
    serviceId: z.string().min(1),
    quantity: z.number().int().min(1, "Quantidade: de 1 a 30.").max(30, "Quantidade: de 1 a 30."),
    /** Preço por unidade; vazio usa o do serviço. */
    price: z.string().optional(),
  }),
  z.object({
    kind: z.literal("extra"),
    title: z.string().trim().min(2, "Descreva o adicional.").max(80, "Adicional: até 80 caracteres."),
    price: money("Valor do adicional"),
  }),
]);

const projectSchema = z
  .object({
    customerId: z.string().min(1, "Escolha o cliente."),
    title: z.string().trim().min(2, "Dê um nome ao projeto.").max(80, "Nome do projeto: até 80 caracteres."),
    startDate: day("Data de início inválida."),
    dueDate: day("Prazo final inválido."),
    spread: z.boolean().default(true),
    notes: z
      .string()
      .optional()
      .transform((v) => v?.trim() || null)
      .refine((v) => v === null || v.length <= 1000, "Observações: até 1000 caracteres."),
    items: z.array(itemSchema).min(1, "Adicione pelo menos um serviço.").max(30),
    leadId: z.string().optional(),
  })
  .refine((p) => p.dueDate >= p.startDate, { message: "O prazo final precisa ser depois do início.", path: ["dueDate"] });

export type ProjectInput = z.input<typeof projectSchema>;

type NewDeliverable = {
  serviceId: string | null;
  title: string;
  priceCents: number;
  dueDate: string;
  steps: Array<{ name: string; professionalId: string | null; payCents: number; days: number }>;
};

export async function insertDeliverables(tx: Tx, storeId: string, projectId: string, start: string, list: NewDeliverable[], firstPosition: number) {
  for (const [i, d] of list.entries()) {
    const [row] = await tx
      .insert(deliverables)
      .values({ storeId, projectId, serviceId: d.serviceId, title: d.title, priceCents: d.priceCents, dueDate: d.dueDate, position: firstPosition + i })
      .returning({ id: deliverables.id });
    if (d.steps.length) {
      const dues = scheduleSteps(d.steps.map((s) => s.days), start, d.dueDate);
      await tx.insert(deliverableSteps).values(
        d.steps.map((s, position) => ({
          storeId,
          deliverableId: row.id,
          name: s.name,
          professionalId: s.professionalId,
          payCents: s.payCents,
          dueDate: dues[position],
          position,
        })),
      );
    }
  }
}

/** Monta as entregas dos itens: "Reel × 4" vira Reel 1 de 4 … 4 de 4, cada um com as etapas do serviço. */
export async function buildDeliverables(
  tx: Tx,
  storeId: string,
  items: z.output<typeof itemSchema>[],
  start: string,
  due: string,
  spread: boolean,
): Promise<NewDeliverable[]> {
  const serviceIds = items.flatMap((i) => (i.kind === "service" ? [i.serviceId] : []));
  const svcs = serviceIds.length
    ? await tx.select().from(services).where(and(eq(services.storeId, storeId), inArray(services.id, serviceIds)))
    : [];
  const steps = serviceIds.length
    ? await tx
        .select()
        .from(serviceSteps)
        .where(and(eq(serviceSteps.storeId, storeId), inArray(serviceSteps.serviceId, serviceIds)))
        .orderBy(asc(serviceSteps.position))
    : [];
  const out: NewDeliverable[] = [];
  for (const item of items) {
    if (item.kind === "extra") {
      out.push({ serviceId: null, title: item.title, priceCents: item.price, dueDate: due, steps: [] });
      continue;
    }
    const svc = svcs.find((s) => s.id === item.serviceId);
    if (!svc) throw new RuleError("Serviço não encontrado. Recarregue a tela.");
    let unit = svc.priceCents;
    if (item.price?.trim()) {
      const p = parseBRL(item.price);
      if (p === null || p > 100_000_000) throw new RuleError(`Preço de ${svc.name} inválido. Ex.: 250,00`);
      unit = p;
    }
    const template = steps
      .filter((s) => s.serviceId === svc.id)
      .map((s) => ({ name: s.name, professionalId: s.professionalId, payCents: s.payCents, days: s.days }));
    const dues = spread && item.quantity > 1 ? spreadDueDates(item.quantity, start, due) : Array(item.quantity).fill(due);
    for (let k = 0; k < item.quantity; k++) {
      out.push({
        serviceId: svc.id,
        title: item.quantity > 1 ? `${svc.name} ${k + 1} de ${item.quantity}` : svc.name,
        priceCents: unit,
        dueDate: dues[k],
        steps: template,
      });
    }
  }
  return out;
}

/** Preço do projeto = valor fixo do pacote (se for mês de contrato) + entregas não retiradas. */
export async function recalcProject(tx: Tx, projectId: string) {
  const [sum] = await tx
    .select({ total: sql<number>`coalesce(sum(${deliverables.priceCents}), 0)::int` })
    .from(deliverables)
    .where(and(eq(deliverables.projectId, projectId), isNull(deliverables.canceledAt)));
  await tx
    .update(projects)
    .set({ priceCents: sql`${projects.baseCents} + ${sum.total}` })
    .where(eq(projects.id, projectId));
}

/** Marca a entrega como concluída quando todas as etapas terminam (e desfaz se alguma reabrir). */
async function syncCompletion(tx: Tx, deliverableId: string) {
  const steps = await tx.select().from(deliverableSteps).where(eq(deliverableSteps.deliverableId, deliverableId));
  const [d] = await tx.select().from(deliverables).where(eq(deliverables.id, deliverableId));
  if (!d) return;
  const allDone = steps.length > 0 && steps.every((s) => s.status === "done");
  const doneAt = allDone ? new Date(Math.max(...steps.map((s) => s.completedAt?.getTime() ?? 0))) : null;
  if (allDone !== Boolean(d.completedAt)) {
    await tx.update(deliverables).set({ completedAt: doneAt }).where(eq(deliverables.id, deliverableId));
  }
  // O projeto acompanha: tudo entregue → concluído; algo reaberto → volta a ativo.
  const items = await tx
    .select({ completedAt: deliverables.completedAt, id: deliverables.id })
    .from(deliverables)
    .where(and(eq(deliverables.projectId, d.projectId), isNull(deliverables.canceledAt)));
  const finished = items.length > 0 && items.every((i) => (i.id === d.id ? allDone : i.completedAt));
  const [p] = await tx.select().from(projects).where(eq(projects.id, d.projectId));
  if (finished && p.status === "active") {
    await tx.update(projects).set({ status: "done", completedAt: new Date() }).where(eq(projects.id, p.id));
  } else if (!finished && p.status === "done") {
    await tx.update(projects).set({ status: "active", completedAt: null }).where(eq(projects.id, p.id));
  }
}

export async function createProject(db: Db, actor: Actor, input: ProjectInput) {
  assertCan(actor, "projects.edit");
  const r = projectSchema.safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  const data = r.data;
  return db.transaction(async (tx) => {
    const [c] = await tx
      .select({ id: customers.id })
      .from(customers)
      .where(and(eq(customers.id, data.customerId), eq(customers.storeId, actor.storeId), isNull(customers.deletedAt)));
    if (!c) throw new RuleError("Cliente não encontrado.");
    const list = await buildDeliverables(tx, actor.storeId, data.items, data.startDate, data.dueDate, data.spread);
    let leadId: string | null = null;
    if (data.leadId) {
      const [l] = await tx.select({ id: leads.id }).from(leads).where(and(eq(leads.id, data.leadId), eq(leads.storeId, actor.storeId)));
      leadId = l?.id ?? null;
    }
    const [project] = await tx
      .insert(projects)
      .values({
        storeId: actor.storeId,
        customerId: data.customerId,
        title: data.title,
        startDate: data.startDate,
        dueDate: data.dueDate,
        notes: data.notes,
        leadId,
        createdBy: actor.userId,
      })
      .returning();
    await insertDeliverables(tx, actor.storeId, project.id, data.startDate, list, 0);
    await recalcProject(tx, project.id);
    await audit(tx, {
      storeId: actor.storeId,
      userId: actor.userId,
      action: "project.create",
      entity: "project",
      entityId: project.id,
      data: { title: data.title, deliverables: list.length },
    });
    return project;
  });
}

async function ownProject(tx: Reader, actor: Actor, id: string) {
  const [p] = await tx.select().from(projects).where(and(eq(projects.id, id), eq(projects.storeId, actor.storeId)));
  if (!p) throw new RuleError("Projeto não encontrado.");
  return p;
}

async function ownDeliverable(tx: Reader, actor: Actor, id: string) {
  const [d] = await tx
    .select()
    .from(deliverables)
    .where(and(eq(deliverables.id, id), eq(deliverables.storeId, actor.storeId)));
  if (!d) throw new RuleError("Entrega não encontrada.");
  return d;
}

async function ownStep(tx: Reader, actor: Actor, id: string) {
  const [s] = await tx
    .select()
    .from(deliverableSteps)
    .where(and(eq(deliverableSteps.id, id), eq(deliverableSteps.storeId, actor.storeId)));
  if (!s) throw new RuleError("Etapa não encontrada.");
  return s;
}

/** Acrescenta serviços ou adicionais a um projeto existente. */
export async function addProjectItems(db: Db, actor: Actor, projectId: string, input: { items: unknown[]; dueDate: string }) {
  assertCan(actor, "projects.edit");
  const r = z
    .object({ items: z.array(itemSchema).min(1).max(30), dueDate: day("Prazo inválido.") })
    .safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  return db.transaction(async (tx) => {
    const p = await ownProject(tx, actor, projectId);
    if (p.status === "canceled") throw new RuleError("Este projeto foi cancelado.");
    const start = localDay() > p.startDate ? localDay() : p.startDate;
    const list = await buildDeliverables(tx, actor.storeId, r.data.items, start, r.data.dueDate, true);
    const [max] = await tx
      .select({ n: sql<number>`coalesce(max(${deliverables.position}), -1)::int` })
      .from(deliverables)
      .where(eq(deliverables.projectId, projectId));
    await insertDeliverables(tx, actor.storeId, projectId, start, list, max.n + 1);
    await recalcProject(tx, projectId);
    if (p.status === "done") await tx.update(projects).set({ status: "active", completedAt: null }).where(eq(projects.id, projectId));
    await audit(tx, {
      storeId: actor.storeId,
      userId: actor.userId,
      action: "project.items",
      entity: "project",
      entityId: projectId,
      data: { added: list.map((d) => d.title) },
    });
  });
}

const projectEditSchema = z
  .object({
    title: z.string().trim().min(2, "Dê um nome ao projeto.").max(80),
    startDate: day("Data de início inválida."),
    dueDate: day("Prazo final inválido."),
    notes: z
      .string()
      .optional()
      .transform((v) => v?.trim() || null)
      .refine((v) => v === null || v.length <= 1000, "Observações: até 1000 caracteres."),
  })
  .refine((p) => p.dueDate >= p.startDate, { message: "O prazo final precisa ser depois do início.", path: ["dueDate"] });

export async function updateProject(db: Db, actor: Actor, id: string, input: z.input<typeof projectEditSchema>) {
  assertCan(actor, "projects.edit");
  const r = projectEditSchema.safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  await ownProject(db, actor, id);
  await db.update(projects).set(r.data).where(eq(projects.id, id));
}

export async function setProjectStatus(db: Db, actor: Actor, id: string, status: "active" | "paused" | "canceled") {
  assertCan(actor, "projects.edit");
  return db.transaction(async (tx) => {
    const p = await ownProject(tx, actor, id);
    if (p.status === status) return;
    if (status === "canceled" && p.receivedCents > 0) {
      throw new RuleError("Este projeto já tem recebimentos. Estorne as vendas antes de cancelar.");
    }
    await tx.update(projects).set({ status, completedAt: null }).where(eq(projects.id, id));
    await audit(tx, {
      storeId: actor.storeId,
      userId: actor.userId,
      action: "project.status",
      entity: "project",
      entityId: id,
      data: { from: p.status, to: status },
    });
  });
}

/* ---------------------------------------------------------------------------
 * Entregas e etapas
 * ------------------------------------------------------------------------- */

const deliverableEditSchema = z.object({
  title: z.string().trim().min(2, "Dê um nome à entrega.").max(80, "Nome da entrega: até 80 caracteres."),
  price: money("Valor"),
  dueDate: day("Prazo inválido."),
});

export async function updateDeliverable(db: Db, actor: Actor, id: string, input: z.input<typeof deliverableEditSchema>) {
  assertCan(actor, "projects.edit");
  const r = deliverableEditSchema.safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  return db.transaction(async (tx) => {
    const d = await ownDeliverable(tx, actor, id);
    await tx
      .update(deliverables)
      .set({ title: r.data.title, priceCents: r.data.price, dueDate: r.data.dueDate })
      .where(eq(deliverables.id, id));
    await recalcProject(tx, d.projectId);
  });
}

/** Tira a entrega do projeto. Etapas já pagas ao profissional impedem (o repasse continua valendo). */
export async function cancelDeliverable(db: Db, actor: Actor, id: string) {
  assertCan(actor, "projects.edit");
  return db.transaction(async (tx) => {
    const d = await ownDeliverable(tx, actor, id);
    const steps = await tx.select().from(deliverableSteps).where(eq(deliverableSteps.deliverableId, id));
    if (steps.some((s) => s.payoutExpenseId)) {
      throw new RuleError("Esta entrega tem etapas já repassadas ao profissional e não pode sair do projeto.");
    }
    await tx.update(deliverables).set({ canceledAt: new Date() }).where(eq(deliverables.id, id));
    await recalcProject(tx, d.projectId);
    await audit(tx, {
      storeId: actor.storeId,
      userId: actor.userId,
      action: "deliverable.cancel",
      entity: "deliverable",
      entityId: id,
      data: { title: d.title },
    });
  });
}

const stepSchema = z.object({
  name: stepName,
  professionalId: optionalId,
  pay: money("Valor da etapa"),
  dueDate: day("Prazo da etapa inválido."),
});

export type StepInput = z.input<typeof stepSchema>;

/** Nova etapa em qualquer ponto do processo (ex.: "Entrega do terceirizado" entre Gravação e Edição). */
export async function addStep(db: Db, actor: Actor, deliverableId: string, afterStepId: string | null, input: StepInput) {
  assertCan(actor, "projects.edit");
  const r = stepSchema.safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  return db.transaction(async (tx) => {
    const d = await ownDeliverable(tx, actor, deliverableId);
    if (d.canceledAt) throw new RuleError("Esta entrega foi retirada do projeto.");
    await assertProfessional(tx, actor.storeId, r.data.professionalId);
    const steps = await tx
      .select()
      .from(deliverableSteps)
      .where(eq(deliverableSteps.deliverableId, deliverableId))
      .orderBy(asc(deliverableSteps.position));
    let position = 0;
    if (afterStepId) {
      const idx = steps.findIndex((s) => s.id === afterStepId);
      if (idx < 0) throw new RuleError("Etapa de referência não encontrada.");
      position = idx + 1;
    }
    // Abre espaço: quem vem depois anda uma posição.
    for (const s of steps.slice(position)) {
      await tx.update(deliverableSteps).set({ position: s.position + 1 }).where(eq(deliverableSteps.id, s.id));
    }
    for (const [i, s] of steps.slice(0, position).entries()) {
      if (s.position !== i) await tx.update(deliverableSteps).set({ position: i }).where(eq(deliverableSteps.id, s.id));
    }
    const [row] = await tx
      .insert(deliverableSteps)
      .values({
        storeId: actor.storeId,
        deliverableId,
        name: r.data.name,
        professionalId: r.data.professionalId,
        payCents: r.data.pay,
        dueDate: r.data.dueDate,
        position,
      })
      .returning();
    await syncCompletion(tx, deliverableId);
    return row;
  });
}

export async function updateStep(db: Db, actor: Actor, id: string, input: StepInput) {
  assertCan(actor, "projects.edit");
  const r = stepSchema.safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  return db.transaction(async (tx) => {
    const s = await ownStep(tx, actor, id);
    await assertProfessional(tx, actor.storeId, r.data.professionalId);
    if (s.payoutExpenseId && (s.payCents !== r.data.pay || s.professionalId !== r.data.professionalId)) {
      throw new RuleError("Esta etapa já foi repassada: o profissional e o valor não mudam mais.");
    }
    await tx
      .update(deliverableSteps)
      .set({ name: r.data.name, professionalId: r.data.professionalId, payCents: r.data.pay, dueDate: r.data.dueDate })
      .where(eq(deliverableSteps.id, id));
  });
}

export async function removeStep(db: Db, actor: Actor, id: string) {
  assertCan(actor, "projects.edit");
  return db.transaction(async (tx) => {
    const s = await ownStep(tx, actor, id);
    if (s.payoutExpenseId) throw new RuleError("Esta etapa já foi repassada ao profissional e não pode ser removida.");
    await tx.delete(deliverableSteps).where(eq(deliverableSteps.id, id));
    const rest = await tx
      .select({ id: deliverableSteps.id })
      .from(deliverableSteps)
      .where(eq(deliverableSteps.deliverableId, s.deliverableId))
      .orderBy(asc(deliverableSteps.position));
    for (const [i, x] of rest.entries()) await tx.update(deliverableSteps).set({ position: i }).where(eq(deliverableSteps.id, x.id));
    await syncCompletion(tx, s.deliverableId);
  });
}

export async function moveStep(db: Db, actor: Actor, id: string, direction: "up" | "down") {
  assertCan(actor, "projects.edit");
  return db.transaction(async (tx) => {
    const s = await ownStep(tx, actor, id);
    const steps = await tx
      .select()
      .from(deliverableSteps)
      .where(eq(deliverableSteps.deliverableId, s.deliverableId))
      .orderBy(asc(deliverableSteps.position));
    const i = steps.findIndex((x) => x.id === id);
    const j = direction === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= steps.length) return;
    [steps[i], steps[j]] = [steps[j], steps[i]];
    for (const [k, x] of steps.entries()) await tx.update(deliverableSteps).set({ position: k }).where(eq(deliverableSteps.id, x.id));
  });
}

export async function setStepStatus(db: Db, actor: Actor, id: string, status: StepStatus) {
  assertCan(actor, "projects.edit");
  return db.transaction(async (tx) => {
    const s = await ownStep(tx, actor, id);
    if (s.status === status) return;
    if (s.payoutExpenseId && status !== "done") {
      throw new RuleError("Esta etapa já foi repassada ao profissional e não pode ser reaberta.");
    }
    await tx
      .update(deliverableSteps)
      .set({
        status,
        completedAt: status === "done" ? new Date() : null,
        completedBy: status === "done" ? actor.userId : null,
      })
      .where(eq(deliverableSteps.id, id));
    await syncCompletion(tx, s.deliverableId);
  });
}

/* ---------------------------------------------------------------------------
 * Recebimentos do cliente (viram vendas: entram no faturamento e no caixa)
 * ------------------------------------------------------------------------- */

const receiveSchema = z.object({
  amount: z.string(),
  paymentMethod: z.enum(PAYMENT_METHODS, { error: "Escolha a forma de pagamento." }),
});

export async function receiveProjectPayment(db: Db, actor: Actor, projectId: string, input: z.input<typeof receiveSchema>) {
  assertCan(actor, "sales.create");
  const r = receiveSchema.safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  const cents = parseBRL(r.data.amount);
  if (!cents || cents > 100_000_000) throw new RuleError("Informe um valor válido. Ex.: 1.200,00");
  return db.transaction(async (tx) => {
    const p = await ownProject(tx, actor, projectId);
    if (p.status === "canceled") throw new RuleError("Este projeto foi cancelado.");
    const sale = await insertSale(tx, actor, {
      customerId: p.customerId,
      lines: [{ serviceId: null, description: p.title.slice(0, 60), unitPriceCents: cents, quantity: 1 }],
      paymentMethod: r.data.paymentMethod,
      giveStamp: false,
    });
    await tx
      .update(projects)
      .set({ receivedCents: sql`${projects.receivedCents} + ${cents}` })
      .where(eq(projects.id, projectId));
    return sale;
  });
}

/* ---------------------------------------------------------------------------
 * Leitura
 * ------------------------------------------------------------------------- */

export type StepView = {
  id: string;
  deliverableId: string;
  name: string;
  position: number;
  professionalId: string | null;
  professionalName: string | null;
  payCents: number;
  dueDate: string;
  status: StepStatus;
  completedAt: Date | null;
  paid: boolean;
};

export async function getProject(db: Reader, storeId: string, id: string) {
  const [row] = await db
    .select({ project: projects, customerName: customers.name, customerPhone: customers.phone })
    .from(projects)
    .innerJoin(customers, eq(customers.id, projects.customerId))
    .where(and(eq(projects.id, id), eq(projects.storeId, storeId)));
  if (!row) return null;
  const items = await db
    .select()
    .from(deliverables)
    .where(and(eq(deliverables.projectId, id), isNull(deliverables.canceledAt)))
    .orderBy(asc(deliverables.position));
  const steps = items.length
    ? await db
        .select({ step: deliverableSteps, professionalName: professionals.name })
        .from(deliverableSteps)
        .leftJoin(professionals, eq(professionals.id, deliverableSteps.professionalId))
        .where(inArray(deliverableSteps.deliverableId, items.map((d) => d.id)))
        .orderBy(asc(deliverableSteps.position))
    : [];
  return {
    ...row,
    deliverables: items.map((d) => ({
      ...d,
      steps: steps
        .filter((s) => s.step.deliverableId === d.id)
        .map((s): StepView => ({
          ...s.step,
          professionalName: s.professionalName,
          paid: Boolean(s.step.payoutExpenseId),
        })),
    })),
  };
}

/** Projetos com progresso (etapas concluídas / total), custo com profissionais e o próximo prazo em aberto. */
export async function listProjects(db: Reader, storeId: string, opts: { status?: "open" | "closed" } = {}) {
  const where =
    opts.status === "closed"
      ? and(eq(projects.storeId, storeId), inArray(projects.status, ["done", "canceled"]))
      : and(eq(projects.storeId, storeId), inArray(projects.status, ["active", "paused"]));
  const rows = await db
    .select({ project: projects, customerName: customers.name })
    .from(projects)
    .innerJoin(customers, eq(customers.id, projects.customerId))
    .where(where)
    .orderBy(asc(projects.dueDate))
    .limit(200);
  if (!rows.length) return [];
  const stats = await db
    .select({
      projectId: deliverables.projectId,
      total: sql<number>`count(${deliverableSteps.id})::int`,
      done: sql<number>`count(${deliverableSteps.id}) filter (where ${deliverableSteps.status} = 'done')::int`,
      cost: sql<number>`coalesce(sum(${deliverableSteps.payCents}), 0)::int`,
      late: sql<number>`count(${deliverableSteps.id}) filter (where ${deliverableSteps.status} <> 'done' and ${deliverableSteps.dueDate} < ${localDay()})::int`,
      nextDue: sql<string | null>`min(${deliverableSteps.dueDate}) filter (where ${deliverableSteps.status} <> 'done')`,
    })
    .from(deliverables)
    .leftJoin(deliverableSteps, eq(deliverableSteps.deliverableId, deliverables.id))
    .where(and(inArray(deliverables.projectId, rows.map((r) => r.project.id)), isNull(deliverables.canceledAt)))
    .groupBy(deliverables.projectId);
  return rows.map((r) => {
    const s = stats.find((x) => x.projectId === r.project.id);
    return {
      ...r,
      stepsTotal: s?.total ?? 0,
      stepsDone: s?.done ?? 0,
      costCents: s?.cost ?? 0,
      lateSteps: s?.late ?? 0,
      nextDue: s?.nextDue ? String(s.nextDue).slice(0, 10) : null,
    };
  });
}

/** Fila de trabalho: etapas em aberto de projetos ativos, por prazo. */
export async function openSteps(db: Reader, storeId: string, opts: { professionalId?: string | null; until?: string } = {}) {
  const conds = [
    eq(deliverableSteps.storeId, storeId),
    ne(deliverableSteps.status, "done"),
    isNull(deliverables.canceledAt),
    eq(projects.status, "active"),
  ];
  if (opts.professionalId === null) conds.push(isNull(deliverableSteps.professionalId));
  else if (opts.professionalId) conds.push(eq(deliverableSteps.professionalId, opts.professionalId));
  if (opts.until) conds.push(lte(deliverableSteps.dueDate, opts.until));
  const rows = await db
    .select({
      step: deliverableSteps,
      professionalName: professionals.name,
      deliverableTitle: deliverables.title,
      deliverableDue: deliverables.dueDate,
      projectId: projects.id,
      projectTitle: projects.title,
      customerName: customers.name,
    })
    .from(deliverableSteps)
    .innerJoin(deliverables, eq(deliverables.id, deliverableSteps.deliverableId))
    .innerJoin(projects, eq(projects.id, deliverables.projectId))
    .innerJoin(customers, eq(customers.id, projects.customerId))
    .leftJoin(professionals, eq(professionals.id, deliverableSteps.professionalId))
    .where(and(...conds))
    .orderBy(asc(deliverableSteps.dueDate), asc(deliverables.dueDate), asc(deliverableSteps.position))
    .limit(500);
  // Só a etapa "da vez" de cada entrega está liberada; as seguintes aguardam a anterior.
  const firstOpen = new Map<string, number>();
  for (const r of rows) {
    const cur = firstOpen.get(r.step.deliverableId);
    if (cur === undefined || r.step.position < cur) firstOpen.set(r.step.deliverableId, r.step.position);
  }
  return rows.map((r) => ({ ...r, blocked: firstOpen.get(r.step.deliverableId) !== r.step.position }));
}

/** Indicadores de prazo do mês: entregas concluídas no prazo, atrasadas em aberto e o que vence na semana. */
export async function deadlineMetrics(db: Reader, storeId: string, month: string, today: string = localDay()) {
  const { start, end } = monthRange(month);
  const finished = await db
    .select({ dueDate: deliverables.dueDate, completedAt: deliverables.completedAt })
    .from(deliverables)
    .where(
      and(
        eq(deliverables.storeId, storeId),
        isNull(deliverables.canceledAt),
        gte(deliverables.completedAt, start),
        lt(deliverables.completedAt, end),
      ),
    );
  const onTime = finished.filter((d) => localDay(d.completedAt!) <= d.dueDate).length;
  const open = await db
    .select({ dueDate: deliverables.dueDate })
    .from(deliverables)
    .innerJoin(projects, eq(projects.id, deliverables.projectId))
    .where(
      and(
        eq(deliverables.storeId, storeId),
        isNull(deliverables.canceledAt),
        isNull(deliverables.completedAt),
        eq(projects.status, "active"),
      ),
    );
  const weekEnd = addDays(today, 7);
  const [steps] = await db
    .select({
      late: sql<number>`count(*) filter (where ${deliverableSteps.dueDate} < ${today})::int`,
      today: sql<number>`count(*) filter (where ${deliverableSteps.dueDate} = ${today})::int`,
    })
    .from(deliverableSteps)
    .innerJoin(deliverables, eq(deliverables.id, deliverableSteps.deliverableId))
    .innerJoin(projects, eq(projects.id, deliverables.projectId))
    .where(
      and(
        eq(deliverableSteps.storeId, storeId),
        ne(deliverableSteps.status, "done"),
        isNull(deliverables.canceledAt),
        eq(projects.status, "active"),
      ),
    );
  return {
    deliveredCount: finished.length,
    onTimeCount: onTime,
    /** null quando ainda não houve entrega no mês. */
    onTimeRate: finished.length ? onTime / finished.length : null,
    openCount: open.length,
    lateDeliverables: open.filter((d) => d.dueDate < today).length,
    dueThisWeek: open.filter((d) => d.dueDate >= today && d.dueDate <= weekEnd).length,
    lateSteps: steps?.late ?? 0,
    stepsToday: steps?.today ?? 0,
  };
}

/* ---------------------------------------------------------------------------
 * Repasses aos profissionais: etapas entregues ainda não pagas
 * ------------------------------------------------------------------------- */

export async function pendingPayouts(db: Reader, storeId: string) {
  const rows = await db
    .select({
      professionalId: deliverableSteps.professionalId,
      name: professionals.name,
      count: sql<number>`count(*)::int`,
      totalCents: sql<number>`sum(${deliverableSteps.payCents})::int`,
    })
    .from(deliverableSteps)
    .innerJoin(professionals, eq(professionals.id, deliverableSteps.professionalId))
    .where(
      and(
        eq(deliverableSteps.storeId, storeId),
        eq(deliverableSteps.status, "done"),
        isNull(deliverableSteps.payoutExpenseId),
        sql`${deliverableSteps.payCents} > 0`,
      ),
    )
    .groupBy(deliverableSteps.professionalId, professionals.name)
    .orderBy(asc(professionals.name));
  return rows.map((r) => ({ ...r, professionalId: r.professionalId! }));
}

/** Lança o repasse em Finanças (conta a pagar, categoria Equipe) e marca as etapas como repassadas. */
export async function launchPayout(db: Db, actor: Actor, professionalId: string) {
  assertCan(actor, "finance.edit");
  return db.transaction(async (tx) => {
    const [pro] = await tx
      .select()
      .from(professionals)
      .where(and(eq(professionals.id, professionalId), eq(professionals.storeId, actor.storeId)));
    if (!pro) throw new RuleError("Profissional não encontrado.");
    const steps = await tx
      .select({ id: deliverableSteps.id, payCents: deliverableSteps.payCents })
      .from(deliverableSteps)
      .where(
        and(
          eq(deliverableSteps.storeId, actor.storeId),
          eq(deliverableSteps.professionalId, professionalId),
          eq(deliverableSteps.status, "done"),
          isNull(deliverableSteps.payoutExpenseId),
          sql`${deliverableSteps.payCents} > 0`,
        ),
      )
      .for("update");
    if (!steps.length) throw new RuleError(`Nada a repassar para ${pro.name}.`);
    const total = steps.reduce((n, s) => n + s.payCents, 0);
    const [expense] = await tx
      .insert(expenses)
      .values({
        storeId: actor.storeId,
        description: `Repasse ${pro.name} (${steps.length} ${steps.length === 1 ? "etapa" : "etapas"})`.slice(0, 80),
        category: "equipe",
        amountCents: total,
        dueDate: localDay(),
        professionalId,
        createdBy: actor.userId,
      })
      .returning();
    await tx
      .update(deliverableSteps)
      .set({ payoutExpenseId: expense.id })
      .where(inArray(deliverableSteps.id, steps.map((s) => s.id)));
    await audit(tx, {
      storeId: actor.storeId,
      userId: actor.userId,
      action: "payout.launch",
      entity: "expense",
      entityId: expense.id,
      data: { professional: pro.name, steps: steps.length, totalCents: total },
    });
    return { expenseId: expense.id, totalCents: total, count: steps.length };
  });
}
