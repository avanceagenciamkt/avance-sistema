import "server-only";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { LEAD_STAGE_INFO } from "@/lib/agency-labels";
import { addDays, isDay, localDay } from "@/lib/dates";
import { parseBRL } from "@/lib/money";
import { isValidPhone, normalizePhone } from "@/lib/phone";
import { audit } from "@/server/audit";
import type { Db } from "@/server/db/client";
import { customers, LEAD_EVENT_TYPES, LEAD_SOURCES, LEAD_STAGES, leadEvents, leads, type LeadStage } from "@/server/db/schema";
import { searchKey } from "@/lib/text";
import { assertCan, isUniqueViolation, RuleError, type Actor } from "@/server/errors";

type Reader = Pick<Db, "select">;

const optText = (max: number, label: string) =>
  z
    .string()
    .optional()
    .transform((v) => v?.trim() || null)
    .refine((v) => v === null || v.length <= max, `${label}: até ${max} caracteres.`);

const leadSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome do contato.").max(80, "Nome: até 80 caracteres."),
  company: optText(80, "Empresa"),
  phone: z
    .string()
    .optional()
    .transform((v) => normalizePhone(v))
    .refine((v) => v === null || isValidPhone(v), "Telefone inválido. Use DDD + número."),
  email: optText(120, "E-mail").refine((v) => v === null || /^\S+@\S+\.\S+$/.test(v), "E-mail inválido."),
  source: z.enum(LEAD_SOURCES, { error: "Escolha a origem." }),
  value: z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (!v?.trim()) return 0;
      const c = parseBRL(v);
      if (c === null || c > 100_000_000) {
        ctx.addIssue({ code: "custom", message: "Valor estimado inválido. Ex.: 1.500,00" });
        return z.NEVER;
      }
      return c;
    }),
  hasBudget: z.boolean().default(false),
  isDecisionMaker: z.boolean().default(false),
  hasNeed: z.boolean().default(false),
  hasTiming: z.boolean().default(false),
  nextAction: optText(120, "Próximo passo"),
  nextActionDate: z
    .string()
    .optional()
    .transform((v) => v || null)
    .refine((v) => v === null || isDay(v), "Data do próximo passo inválida."),
  notes: optText(2000, "Observações"),
});

export type LeadInput = z.input<typeof leadSchema>;

function parseLead(input: LeadInput) {
  const r = leadSchema.safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  const { value, ...rest } = r.data;
  return { ...rest, valueCents: value };
}

export function leadScore(l: { hasBudget: boolean; isDecisionMaker: boolean; hasNeed: boolean; hasTiming: boolean }) {
  return Number(l.hasBudget) + Number(l.isDecisionMaker) + Number(l.hasNeed) + Number(l.hasTiming);
}

export async function createLead(db: Db, actor: Actor, input: LeadInput) {
  assertCan(actor, "crm.edit");
  const data = parseLead(input);
  return db.transaction(async (tx) => {
    const [lead] = await tx.insert(leads).values({ ...data, storeId: actor.storeId, createdBy: actor.userId }).returning();
    await tx.insert(leadEvents).values({
      storeId: actor.storeId,
      leadId: lead.id,
      type: "etapa",
      toStage: "novo",
      text: "Lead cadastrado",
      userId: actor.userId,
    });
    return lead;
  });
}

async function ownLead(db: Reader, actor: Actor, id: string) {
  const [l] = await db.select().from(leads).where(and(eq(leads.id, id), eq(leads.storeId, actor.storeId)));
  if (!l) throw new RuleError("Lead não encontrado.");
  return l;
}

export async function updateLead(db: Db, actor: Actor, id: string, input: LeadInput) {
  assertCan(actor, "crm.edit");
  const data = parseLead(input);
  await ownLead(db, actor, id);
  await db.update(leads).set(data).where(eq(leads.id, id));
}

/** Muda a etapa do funil e deixa registrado no histórico. Perdido pede o motivo. */
export async function moveLead(db: Db, actor: Actor, id: string, stage: LeadStage, reason?: string) {
  assertCan(actor, "crm.edit");
  if (!LEAD_STAGES.includes(stage)) throw new RuleError("Etapa inválida.");
  const lostReason = reason?.trim() || null;
  if (stage === "perdido" && (!lostReason || lostReason.length < 3)) throw new RuleError("Diga o motivo da perda: ajuda a vender melhor.");
  if (lostReason && lostReason.length > 200) throw new RuleError("Motivo: até 200 caracteres.");
  return db.transaction(async (tx) => {
    const l = await ownLead(tx, actor, id);
    if (l.stage === stage) return;
    await tx
      .update(leads)
      .set({ stage, stageChangedAt: new Date(), lostReason: stage === "perdido" ? lostReason : null })
      .where(eq(leads.id, id));
    await tx.insert(leadEvents).values({
      storeId: actor.storeId,
      leadId: id,
      type: "etapa",
      fromStage: l.stage,
      toStage: stage,
      text: stage === "perdido" ? lostReason : null,
      userId: actor.userId,
    });
  });
}

const eventSchema = z.object({
  type: z.enum(LEAD_EVENT_TYPES.filter((t) => t !== "etapa") as ["nota", "ligacao", "reuniao", "mensagem"]),
  text: z.string().trim().min(2, "Escreva o que aconteceu.").max(1000, "Até 1000 caracteres."),
});

export async function addLeadEvent(db: Db, actor: Actor, id: string, input: z.input<typeof eventSchema>) {
  assertCan(actor, "crm.edit");
  const r = eventSchema.safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  await ownLead(db, actor, id);
  await db.insert(leadEvents).values({ storeId: actor.storeId, leadId: id, type: r.data.type, text: r.data.text, userId: actor.userId });
  // Registrar contato num lead novo já o move para "Em contato".
  const l = await ownLead(db, actor, id);
  if (l.stage === "novo") await moveLead(db, actor, id, "contato");
}

/** Lead fechado vira cliente (ou se liga ao cliente que já tem o mesmo telefone). */
export async function convertLead(db: Db, actor: Actor, id: string): Promise<{ customerId: string }> {
  assertCan(actor, "crm.edit");
  assertCan(actor, "customers.edit");
  const l = await ownLead(db, actor, id);
  if (l.customerId) {
    if (l.stage !== "ganho") await moveLead(db, actor, id, "ganho");
    return { customerId: l.customerId };
  }
  const name = (l.company || l.name).slice(0, 80);
  const customerId = await db.transaction(async (tx) => {
    let cid: string | null = null;
    if (l.phone) {
      const [c] = await tx
        .select({ id: customers.id })
        .from(customers)
        .where(and(eq(customers.storeId, actor.storeId), eq(customers.phone, l.phone), isNull(customers.deletedAt)));
      cid = c?.id ?? null;
    }
    if (!cid) {
      try {
        const [c] = await tx
          .insert(customers)
          .values({
            storeId: actor.storeId,
            name,
            searchName: searchKey(name),
            phone: l.phone,
            notes: [l.company ? `Contato: ${l.name}` : null, l.email ? `E-mail: ${l.email}` : null].filter(Boolean).join("\n") || null,
          })
          .returning({ id: customers.id });
        cid = c.id;
      } catch (err) {
        if (isUniqueViolation(err)) throw new RuleError("Já existe um cliente com esse telefone.");
        throw err;
      }
    }
    await tx.update(leads).set({ customerId: cid }).where(eq(leads.id, id));
    await audit(tx, {
      storeId: actor.storeId,
      userId: actor.userId,
      action: "lead.convert",
      entity: "lead",
      entityId: id,
      data: { customerId: cid },
    });
    return cid;
  });
  await moveLead(db, actor, id, "ganho");
  return { customerId };
}

export async function deleteLead(db: Db, actor: Actor, id: string) {
  assertCan(actor, "crm.edit");
  const l = await ownLead(db, actor, id);
  await db.transaction(async (tx) => {
    await tx.delete(leads).where(eq(leads.id, id));
    await audit(tx, { storeId: actor.storeId, userId: actor.userId, action: "lead.delete", entity: "lead", entityId: id, data: { name: l.name } });
  });
}

/* Leitura */

/** Leads do funil: os abertos e os fechados/perdidos dos últimos 60 dias. */
export async function listLeads(db: Reader, storeId: string) {
  const since = new Date(Date.now() - 60 * 86_400_000);
  const rows = await db.select().from(leads).where(eq(leads.storeId, storeId)).orderBy(asc(leads.nextActionDate), desc(leads.createdAt)).limit(500);
  return rows.filter((l) => LEAD_STAGE_INFO[l.stage].open || l.stageChangedAt >= since);
}

export async function getLead(db: Reader, storeId: string, id: string) {
  const [l] = await db.select().from(leads).where(and(eq(leads.id, id), eq(leads.storeId, storeId)));
  if (!l) return null;
  const events = await db.select().from(leadEvents).where(eq(leadEvents.leadId, id)).orderBy(desc(leadEvents.createdAt)).limit(100);
  return { lead: l, events };
}

/** Funil: quantos e quanto em cada etapa, taxa de fechamento dos últimos 90 dias e contatos para hoje. */
export async function crmMetrics(db: Reader, storeId: string, today: string = localDay()) {
  const all = await db
    .select({
      stage: leads.stage,
      valueCents: leads.valueCents,
      nextActionDate: leads.nextActionDate,
      stageChangedAt: leads.stageChangedAt,
    })
    .from(leads)
    .where(eq(leads.storeId, storeId));
  const open = all.filter((l) => LEAD_STAGE_INFO[l.stage].open);
  const since = new Date(`${addDays(today, -90)}T00:00:00-03:00`);
  const closed = all.filter((l) => !LEAD_STAGE_INFO[l.stage].open && l.stageChangedAt >= since);
  const won = closed.filter((l) => l.stage === "ganho").length;
  return {
    byStage: LEAD_STAGES.map((s) => ({
      stage: s,
      count: all.filter((l) => l.stage === s).length,
      valueCents: all.filter((l) => l.stage === s).reduce((n, l) => n + l.valueCents, 0),
    })),
    openCount: open.length,
    pipelineCents: open.reduce((n, l) => n + l.valueCents, 0),
    winRate: closed.length ? won / closed.length : null,
    wonCount: won,
    followUpsToday: open.filter((l) => l.nextActionDate && l.nextActionDate <= today).length,
    withoutNextStep: open.filter((l) => !l.nextActionDate).length,
  };
}

/** Leads com próximo passo para hoje ou atrasado. */
export async function followUps(db: Reader, storeId: string, today: string = localDay()) {
  const rows = await db
    .select()
    .from(leads)
    .where(and(eq(leads.storeId, storeId), inArray(leads.stage, ["novo", "contato", "qualificado", "proposta", "negociacao"])))
    .orderBy(asc(leads.nextActionDate));
  return rows.filter((l) => l.nextActionDate && l.nextActionDate <= today);
}

