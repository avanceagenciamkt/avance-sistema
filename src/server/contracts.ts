import "server-only";
import { and, asc, desc, eq, inArray, isNotNull, lt, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { addDays, daysInMonth, formatMonth, isDay, localDay, monthRange, sameDayInMonth } from "@/lib/dates";
import { parseBRL } from "@/lib/money";
import { buildDeliverables, insertDeliverables, recalcProject } from "@/server/agency";
import { audit } from "@/server/audit";
import type { Db } from "@/server/db/client";
import { contractItems, contracts, customers, leads, projects, services, type Contract, type ContractStatus } from "@/server/db/schema";
import { assertCan, isUniqueViolation, RuleError, type Actor } from "@/server/errors";
import type { Tx } from "@/server/sales";

type Reader = Pick<Db, "select">;

/** A produção de um ciclo é gerada alguns dias antes de ele começar, para dar tempo de planejar. */
export const GENERATE_AHEAD_DAYS = 7;
/** Limite de ciclos atrasados gerados de uma vez (contrato com início muito no passado). */
const MAX_CATCH_UP = 12;

/* ---------------------------------------------------------------------------
 * Ciclos: cada um começa no mesmo dia do mês do início do contrato
 * ------------------------------------------------------------------------- */

export function cycleStart(start: string, k: number): string {
  return sameDayInMonth(start, k);
}

export function cycleEnd(start: string, k: number): string {
  return addDays(sameDayInMonth(start, k + 1), -1);
}

/** Vencimento da mensalidade do ciclo: o próximo "dia X" a partir do início do ciclo. */
export function billingDue(cycleStartDay: string, billingDay: number): string {
  const month = cycleStartDay.slice(0, 7);
  const inMonth = `${month}-${String(Math.min(billingDay, daysInMonth(month))).padStart(2, "0")}`;
  return inMonth >= cycleStartDay ? inMonth : sameDayInMonth(inMonth, 1);
}

export type ChargeStatus = "paid" | "late" | "today" | "open";

export function chargeStatus(priceCents: number, receivedCents: number, due: string, today: string = localDay()): ChargeStatus {
  if (receivedCents >= priceCents) return "paid";
  if (due < today) return "late";
  if (due === today) return "today";
  return "open";
}

/* ---------------------------------------------------------------------------
 * Cadastro
 * ------------------------------------------------------------------------- */

const contractItemSchema = z.union([
  z.object({
    kind: z.literal("service"),
    serviceId: z.string().min(1),
    quantity: z.number().int().min(1, "Quantidade por mês: de 1 a 30.").max(30, "Quantidade por mês: de 1 a 30."),
  }),
  z.object({
    kind: z.literal("extra"),
    title: z.string().trim().min(2, "Descreva o item.").max(80, "Item: até 80 caracteres."),
  }),
]);

const monthly = z.string().transform((v, ctx) => {
  const cents = parseBRL(v ?? "");
  if (!cents || cents > 100_000_000) {
    ctx.addIssue({ code: "custom", message: "Informe o valor mensal. Ex.: 1.500,00" });
    return z.NEVER;
  }
  return cents;
});

const baseFields = {
  title: z.string().trim().min(2, "Dê um nome ao pacote.").max(60, "Nome do pacote: até 60 caracteres."),
  monthly,
  billingDay: z.number().int().min(1, "Dia de vencimento: de 1 a 28.").max(28, "Dia de vencimento: de 1 a 28."),
  endDate: z
    .string()
    .optional()
    .transform((v) => v?.trim() || null)
    .refine((v) => v === null || isDay(v), "Data de término inválida."),
  spread: z.boolean().default(true),
  notes: z
    .string()
    .optional()
    .transform((v) => v?.trim() || null)
    .refine((v) => v === null || v.length <= 1000, "Observações: até 1000 caracteres."),
  items: z.array(contractItemSchema).min(1, "Inclua pelo menos um serviço no pacote.").max(20),
};

const createSchema = z
  .object({
    ...baseFields,
    customerId: z.string().min(1, "Escolha o cliente."),
    startDate: z.string().refine(isDay, "Data de início inválida."),
    leadId: z.string().optional(),
  })
  .refine((c) => !c.endDate || c.endDate >= c.startDate, { message: "O término precisa ser depois do início.", path: ["endDate"] });

const editSchema = z.object(baseFields);

export type ContractInput = z.input<typeof createSchema>;
export type ContractEditInput = z.input<typeof editSchema>;

async function checkServices(tx: Reader, storeId: string, items: z.output<typeof contractItemSchema>[]) {
  const ids = items.flatMap((i) => (i.kind === "service" ? [i.serviceId] : []));
  const found = ids.length
    ? await tx.select({ id: services.id, name: services.name }).from(services).where(and(eq(services.storeId, storeId), inArray(services.id, ids)))
    : [];
  return items.map((item, position) => {
    if (item.kind === "extra") return { serviceId: null, title: item.title, quantity: 1, position };
    const s = found.find((f) => f.id === item.serviceId);
    if (!s) throw new RuleError("Serviço não encontrado. Recarregue a tela.");
    return { serviceId: s.id, title: s.name, quantity: item.quantity, position };
  });
}

export async function createContract(db: Db, actor: Actor, input: ContractInput, today: string = localDay()) {
  assertCan(actor, "contracts.edit");
  const r = createSchema.safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  const data = r.data;
  const contract = await db.transaction(async (tx) => {
    const [c] = await tx
      .select({ id: customers.id })
      .from(customers)
      .where(and(eq(customers.id, data.customerId), eq(customers.storeId, actor.storeId), sql`${customers.deletedAt} is null`));
    if (!c) throw new RuleError("Cliente não encontrado.");
    const rows = await checkServices(tx, actor.storeId, data.items);
    let leadId: string | null = null;
    if (data.leadId) {
      const [l] = await tx.select({ id: leads.id }).from(leads).where(and(eq(leads.id, data.leadId), eq(leads.storeId, actor.storeId)));
      leadId = l?.id ?? null;
    }
    const [row] = await tx
      .insert(contracts)
      .values({
        storeId: actor.storeId,
        customerId: data.customerId,
        title: data.title,
        monthlyCents: data.monthly,
        billingDay: data.billingDay,
        startDate: data.startDate,
        endDate: data.endDate,
        spread: data.spread,
        notes: data.notes,
        leadId,
        createdBy: actor.userId,
      })
      .returning();
    await tx.insert(contractItems).values(rows.map((i) => ({ ...i, storeId: actor.storeId, contractId: row.id })));
    await audit(tx, {
      storeId: actor.storeId,
      userId: actor.userId,
      action: "contract.create",
      entity: "contract",
      entityId: row.id,
      data: { title: data.title, monthlyCents: data.monthly },
    });
    return row;
  });
  await syncContracts(db, actor.storeId, today, contract.id);
  return contract;
}

async function ownContract(tx: Reader, actor: Actor, id: string) {
  const [c] = await tx.select().from(contracts).where(and(eq(contracts.id, id), eq(contracts.storeId, actor.storeId)));
  if (!c) throw new RuleError("Contrato não encontrado.");
  return c;
}

/** Muda o pacote dali para frente: os meses já gerados ficam como estão (ajuste-os no projeto). */
export async function updateContract(db: Db, actor: Actor, id: string, input: ContractEditInput) {
  assertCan(actor, "contracts.edit");
  const r = editSchema.safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  const data = r.data;
  await db.transaction(async (tx) => {
    const c = await ownContract(tx, actor, id);
    if (c.status === "canceled") throw new RuleError("Este contrato foi cancelado.");
    if (data.endDate && data.endDate < c.startDate) throw new RuleError("O término precisa ser depois do início.");
    const rows = await checkServices(tx, actor.storeId, data.items);
    await tx
      .update(contracts)
      .set({
        title: data.title,
        monthlyCents: data.monthly,
        billingDay: data.billingDay,
        endDate: data.endDate,
        spread: data.spread,
        notes: data.notes,
      })
      .where(eq(contracts.id, id));
    await tx.delete(contractItems).where(eq(contractItems.contractId, id));
    await tx.insert(contractItems).values(rows.map((i) => ({ ...i, storeId: actor.storeId, contractId: id })));
    await audit(tx, { storeId: actor.storeId, userId: actor.userId, action: "contract.update", entity: "contract", entityId: id, data: { monthlyCents: data.monthly } });
  });
}

/**
 * Pausar: não gera os próximos meses. Retomar: segue do ciclo atual, sem gerar os meses parados.
 * Cancelar é definitivo; os meses já gerados continuam (cancele o projeto do mês, se for o caso).
 */
export async function setContractStatus(db: Db, actor: Actor, id: string, status: ContractStatus, today: string = localDay()) {
  assertCan(actor, "contracts.edit");
  await db.transaction(async (tx) => {
    const c = await ownContract(tx, actor, id);
    if (c.status === "canceled") throw new RuleError("Este contrato já foi cancelado.");
    if (c.status === status) return;
    let nextCycle = c.nextCycle;
    if (status === "active") {
      while (cycleEnd(c.startDate, nextCycle) < today) nextCycle++;
    }
    await tx
      .update(contracts)
      .set({ status, nextCycle, canceledAt: status === "canceled" ? new Date() : null })
      .where(eq(contracts.id, id));
    await audit(tx, { storeId: actor.storeId, userId: actor.userId, action: `contract.${status}`, entity: "contract", entityId: id });
  });
  if (status === "active") await syncContracts(db, actor.storeId, today, id);
}

/* ---------------------------------------------------------------------------
 * Geração dos meses: cada ciclo vira um projeto com as entregas do pacote
 * ------------------------------------------------------------------------- */

async function generateCycle(tx: Tx, c: Contract, k: number) {
  const start = cycleStart(c.startDate, k);
  const end = cycleEnd(c.startDate, k);
  const period = start.slice(0, 7);
  const items = await tx.select().from(contractItems).where(eq(contractItems.contractId, c.id)).orderBy(asc(contractItems.position));
  const list = await buildDeliverables(
    tx,
    c.storeId,
    items.map((i) =>
      i.serviceId
        ? { kind: "service" as const, serviceId: i.serviceId, quantity: i.quantity, price: "0" }
        : { kind: "extra" as const, title: i.title, price: 0 },
    ),
    start,
    end,
    c.spread,
  );
  const [project] = await tx
    .insert(projects)
    .values({
      storeId: c.storeId,
      customerId: c.customerId,
      title: `${c.title} – ${formatMonth(period)}`,
      startDate: start,
      dueDate: end,
      baseCents: c.monthlyCents,
      contractId: c.id,
      period,
      billingDueDate: billingDue(start, c.billingDay),
      leadId: c.leadId,
      createdBy: c.createdBy,
    })
    .returning({ id: projects.id });
  await insertDeliverables(tx, c.storeId, project.id, start, list, 0);
  await recalcProject(tx, project.id);
  await tx.update(contracts).set({ nextCycle: k + 1 }).where(eq(contracts.id, c.id));
  await audit(tx, { storeId: c.storeId, userId: null, action: "contract.cycle", entity: "project", entityId: project.id, data: { contractId: c.id, period } });
  return project.id;
}

function cycleAllowed(c: Contract, k: number) {
  return !c.endDate || cycleStart(c.startDate, k) <= c.endDate;
}

/**
 * Gera os meses que já começaram (ou começam nos próximos dias) dos contratos ativos.
 * Roda ao abrir as telas da agência; seguro contra duas abas ao mesmo tempo (índice único por mês).
 */
export async function syncContracts(db: Db, storeId: string, today: string = localDay(), onlyId?: string) {
  const limit = addDays(today, GENERATE_AHEAD_DAYS);
  const active = await db
    .select()
    .from(contracts)
    .where(and(eq(contracts.storeId, storeId), eq(contracts.status, "active"), onlyId ? eq(contracts.id, onlyId) : undefined));
  let created = 0;
  for (const c of active) {
    let k = c.nextCycle;
    let n = 0;
    while (n < MAX_CATCH_UP && cycleStart(c.startDate, k) <= limit && cycleAllowed(c, k)) {
      try {
        await db.transaction(async (tx) => {
          const [fresh] = await tx.select().from(contracts).where(eq(contracts.id, c.id));
          if (!fresh || fresh.status !== "active" || fresh.nextCycle !== k) throw new SkipCycle();
          await generateCycle(tx, fresh, k);
        });
        created++;
      } catch (err) {
        if (!(err instanceof SkipCycle) && !isUniqueViolation(err)) throw err;
        break;
      }
      k++;
      n++;
    }
  }
  return created;
}

class SkipCycle extends Error {}

/** Adianta a produção: gera agora o próximo mês do contrato, mesmo antes da janela automática. */
export async function generateNextCycle(db: Db, actor: Actor, id: string) {
  assertCan(actor, "contracts.edit");
  return db.transaction(async (tx) => {
    const c = await ownContract(tx, actor, id);
    if (c.status !== "active") throw new RuleError("Só contratos ativos geram meses novos.");
    if (!cycleAllowed(c, c.nextCycle)) throw new RuleError("O contrato termina antes do próximo mês.");
    const [ahead] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(projects)
      .where(and(eq(projects.contractId, id), sql`${projects.startDate} > ${localDay()}`));
    if (ahead.n >= 2) throw new RuleError("Já há dois meses gerados à frente. Gere o próximo mais perto da data.");
    return generateCycle(tx, c, c.nextCycle);
  });
}

/* ---------------------------------------------------------------------------
 * Leitura
 * ------------------------------------------------------------------------- */

export async function listContracts(db: Reader, storeId: string) {
  const rows = await db
    .select({ contract: contracts, customerName: customers.name })
    .from(contracts)
    .innerJoin(customers, eq(customers.id, contracts.customerId))
    .where(eq(contracts.storeId, storeId))
    .orderBy(asc(contracts.status), asc(customers.name))
    .limit(300);
  if (!rows.length) return [];
  const ids = rows.map((r) => r.contract.id);
  const items = await db.select().from(contractItems).where(inArray(contractItems.contractId, ids)).orderBy(asc(contractItems.position));
  const open = await db
    .select({
      contractId: projects.contractId,
      due: sql<number>`coalesce(sum(greatest(${projects.priceCents} - ${projects.receivedCents}, 0)), 0)::int`,
    })
    .from(projects)
    .where(and(inArray(projects.contractId, ids), ne(projects.status, "canceled")))
    .groupBy(projects.contractId);
  return rows.map((r) => ({
    ...r,
    items: items.filter((i) => i.contractId === r.contract.id),
    openCents: open.find((o) => o.contractId === r.contract.id)?.due ?? 0,
    nextStart: cycleAllowed(r.contract, r.contract.nextCycle) ? cycleStart(r.contract.startDate, r.contract.nextCycle) : null,
  }));
}

export async function getContract(db: Reader, storeId: string, id: string) {
  const [row] = await db
    .select({ contract: contracts, customerName: customers.name, customerPhone: customers.phone })
    .from(contracts)
    .innerJoin(customers, eq(customers.id, contracts.customerId))
    .where(and(eq(contracts.id, id), eq(contracts.storeId, storeId)));
  if (!row) return null;
  const items = await db.select().from(contractItems).where(eq(contractItems.contractId, id)).orderBy(asc(contractItems.position));
  const cycles = await db
    .select({
      id: projects.id,
      title: projects.title,
      period: projects.period,
      startDate: projects.startDate,
      dueDate: projects.dueDate,
      status: projects.status,
      priceCents: projects.priceCents,
      receivedCents: projects.receivedCents,
      billingDueDate: projects.billingDueDate,
    })
    .from(projects)
    .where(and(eq(projects.contractId, id), eq(projects.storeId, storeId)))
    .orderBy(desc(projects.startDate));
  return {
    ...row,
    items,
    cycles,
    nextStart: cycleAllowed(row.contract, row.contract.nextCycle) ? cycleStart(row.contract.startDate, row.contract.nextCycle) : null,
  };
}

export type Charge = {
  projectId: string;
  title: string;
  contractId: string;
  customerName: string;
  customerPhone: string | null;
  priceCents: number;
  receivedCents: number;
  dueDate: string;
  status: ChargeStatus;
};

/** Cobranças do mês (vencimento no mês) e as atrasadas de meses anteriores ainda em aberto. */
export async function billingOverview(db: Reader, storeId: string, month: string, today: string = localDay()) {
  const { firstDay, lastDay } = monthRange(month);
  const rows = await db
    .select({ project: projects, customerName: customers.name, customerPhone: customers.phone })
    .from(projects)
    .innerJoin(customers, eq(customers.id, projects.customerId))
    .where(
      and(
        eq(projects.storeId, storeId),
        isNotNull(projects.contractId),
        isNotNull(projects.billingDueDate),
        ne(projects.status, "canceled"),
        or(
          and(sql`${projects.billingDueDate} >= ${firstDay}`, sql`${projects.billingDueDate} <= ${lastDay}`),
          and(lt(projects.billingDueDate, firstDay), lt(projects.receivedCents, projects.priceCents)),
        ),
      ),
    )
    .orderBy(asc(projects.billingDueDate), asc(customers.name));
  const charges: Charge[] = rows.map((r) => ({
    projectId: r.project.id,
    title: r.project.title,
    contractId: r.project.contractId!,
    customerName: r.customerName,
    customerPhone: r.customerPhone,
    priceCents: r.project.priceCents,
    receivedCents: r.project.receivedCents,
    dueDate: String(r.project.billingDueDate).slice(0, 10),
    status: chargeStatus(r.project.priceCents, r.project.receivedCents, String(r.project.billingDueDate).slice(0, 10), today),
  }));
  const inMonth = charges.filter((c) => c.dueDate >= firstDay);
  const [mrr] = await db
    .select({
      total: sql<number>`coalesce(sum(${contracts.monthlyCents}), 0)::int`,
      count: sql<number>`count(*)::int`,
    })
    .from(contracts)
    .where(and(eq(contracts.storeId, storeId), eq(contracts.status, "active")));
  const [overdue] = await db
    .select({ total: sql<number>`coalesce(sum(${projects.priceCents} - ${projects.receivedCents}), 0)::int` })
    .from(projects)
    .where(
      and(
        eq(projects.storeId, storeId),
        isNotNull(projects.contractId),
        ne(projects.status, "canceled"),
        lt(projects.billingDueDate, today),
        lt(projects.receivedCents, projects.priceCents),
      ),
    );
  return {
    charges,
    mrrCents: mrr.total,
    activeCount: mrr.count,
    expectedCents: inMonth.reduce((n, c) => n + c.priceCents, 0),
    receivedCents: inMonth.reduce((n, c) => n + Math.min(c.receivedCents, c.priceCents), 0),
    overdueCents: overdue.total,
  };
}
