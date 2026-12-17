import "server-only";
import { and, count, eq, isNull } from "drizzle-orm";
import { formatMonth, isMonth, localDateTime, localDay } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { isValidPhone, normalizePhone } from "@/lib/phone";
import { SEGMENT_INFO } from "@/lib/segments";
import { searchKey, titleCaseName } from "@/lib/text";
import { audit } from "@/server/audit";
import type { Db } from "@/server/db/client";
import {
  appointments,
  cashMovements,
  cashSessions,
  customers,
  expenses,
  orderItems,
  orders,
  professionals,
  saleItems,
  sales,
  SEGMENTS,
  services,
  stores,
  type AppointmentStatus,
  type ExpenseCategory,
  type OrderStatus,
  type PaymentMethod,
  type Segment,
} from "@/server/db/schema";
import { assertCan, RuleError, type Actor } from "@/server/errors";

/**
 * Importação do backup do protótipo "Cartão Fidelidade" (arquivo .json exportado em Ajustes > Dados).
 *
 * Regras:
 * - Só numa loja sem movimento (sem clientes, vendas, horários, pedidos, despesas ou caixas), para não duplicar.
 * - Tudo numa transação: ou entra o backup inteiro, ou nada.
 * - Faturamento do app antigo = atendimentos com valor no histórico de cada cliente. Cada um vira uma venda.
 *   Horários e pedidos entram como registro, sem gerar venda de novo (a venda já veio do histórico).
 * - Valores em reais viram centavos inteiros. Datas sem hora usam o fuso da loja.
 */

export const MAX_BACKUP_CHARS = 8_000_000;
const MAX_ROWS = 20_000;
const CHUNK = 400;
const DEFAULT_MINUTES = 30;

// ---------- leitura tolerante (o app antigo guardava tudo no navegador) ----------

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v.slice(0, MAX_ROWS) : []);
const text = (v: unknown, max = 200): string =>
  (typeof v === "string" ? v : typeof v === "number" ? String(v) : "").replace(/\s+/g, " ").trim().slice(0, max);
const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(",", ".")) : NaN;
  return Number.isFinite(n) ? n : 0;
};
const cents = (reais: unknown): number => Math.max(0, Math.round(num(reais) * 100));
/** Data/hora em milissegundos, aceita só entre 2000 e 2100. */
const instant = (v: unknown): Date | null => {
  const n = num(v);
  return n > 946_684_800_000 && n < 4_102_444_800_000 ? new Date(n) : null;
};
const dayOf = (v: unknown): string | null => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T12:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? null : v;
};
const timeOf = (v: unknown): string => (typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : "09:00");

const PAYMENT: Record<string, PaymentMethod> = { pix: "pix", din: "dinheiro", deb: "debito", cre: "credito" };
const APPOINTMENT_STATUS: Record<string, AppointmentStatus> = {
  ag: "scheduled",
  ok: "done",
  no: "no_show",
  cx: "canceled",
};
const ORDER_STATUS: Record<string, OrderStatus> = { ag: "received", ok: "done", cx: "canceled" };

/** Categoria provável de uma conta a pagar pela descrição. */
export function guessCategory(description: string): ExpenseCategory {
  const k = searchKey(description);
  const has = (re: RegExp) => re.test(k);
  if (has(/\baluguel\b/)) return "aluguel";
  if (has(/\b(luz|energia|agua|internet|telefone|celular|gas|condominio|sabesp|copel|enel|cemig)\b/)) return "contas";
  if (has(/\b(imposto|impostos|das|simples|iptu|inss|mei|darf|taxa)\b/)) return "impostos";
  if (has(/\b(marketing|anuncio|anuncios|propaganda|instagram|facebook|google|panfleto)\b/)) return "marketing";
  if (has(/\b(manutencao|conserto|reparo|reforma)\b/)) return "manutencao";
  if (has(/\b(salario|funcionario|funcionaria|ajudante|diarista|vale)\b/)) return "equipe";
  if (has(/\b(fornecedor|produto|produtos|estoque|mercadoria|insumo|insumos)\b/)) return "produtos";
  return "outros";
}

// ---------- plano: o backup já traduzido para o sistema novo, sem tocar no banco ----------

type Line = { description: string; unitPriceCents: number; quantity: number; totalCents: number };

type PlanCustomer = {
  key: string;
  name: string;
  phone: string | null;
  birthday: string | null;
  notes: string | null;
  stamps: number;
  createdAt: Date | null;
  lastVisitAt: Date | null;
};

export type ImportPlan = {
  storeName: string;
  segment: Segment | null;
  exportedAt: Date | null;
  loyaltyTotal: number;
  loyaltyReward: string;
  services: { name: string; priceCents: number }[];
  professionals: { name: string; commissionPercent: number; active: boolean }[];
  customers: PlanCustomer[];
  sales: {
    customerKey: string;
    professional: string | null;
    occurredAt: Date;
    paymentMethod: PaymentMethod;
    totalCents: number;
    lines: Line[];
  }[];
  appointments: {
    customerKey: string;
    professional: string | null;
    serviceName: string;
    priceCents: number;
    startsAt: Date;
    status: AppointmentStatus;
  }[];
  orders: {
    customerKey: string;
    fulfillment: "pickup" | "delivery";
    address: string | null;
    scheduledFor: Date;
    status: OrderStatus;
    totalCents: number;
    notes: string | null;
    lines: Line[];
  }[];
  expenses: {
    description: string;
    category: ExpenseCategory;
    amountCents: number;
    dueDate: string;
    paidOn: string | null;
    professional: string | null;
  }[];
  cash: {
    openedAt: Date;
    closedAt: Date;
    openingCents: number;
    expectedCents: number;
    countedCents: number;
    differenceCents: number;
    sangriaCents: number;
    suprimentoCents: number;
  }[];
  /** O que fica de fora ou muda, em frases para a pessoa ler antes de confirmar. */
  notes: string[];
};

/** Itens com quantidade inteira que somam o total; senão, uma linha só com o total. */
function linesFrom(items: unknown, totalCents: number, fallback: string): Line[] {
  const parsed = list(items)
    .slice(0, 60)
    .map((i) => {
      const it = obj(i);
      return { description: text(it.n, 120), quantity: num(it.q), unitPriceCents: cents(it.p) };
    })
    .filter((i) => i.description && i.quantity > 0);
  const integer = parsed.length > 0 && parsed.every((i) => Number.isInteger(i.quantity) && i.quantity <= 999);
  if (integer) {
    const lines = parsed.map((i) => ({ ...i, totalCents: i.unitPriceCents * i.quantity }));
    if (lines.reduce((s, l) => s + l.totalCents, 0) === totalCents) return lines;
  }
  const description = parsed.length
    ? parsed
        .map((i) => `${String(i.quantity).replace(".", ",")}x ${i.description}`)
        .join(", ")
        .slice(0, 200)
    : fallback;
  return [{ description, unitPriceCents: totalCents, quantity: 1, totalCents }];
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function parseBackup(raw: string, today: string = localDay()): ImportPlan {
  if (raw.length > MAX_BACKUP_CHARS) throw new RuleError("O arquivo é grande demais. O limite é de 8 MB.");
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new RuleError("Não foi possível ler o arquivo. Use o backup .json exportado em Ajustes > Dados no app antigo.");
  }
  const root = obj(json);
  const data = obj(root.dados);
  if (root.app !== "avance-fidelidade" || !Array.isArray(data.customers)) {
    throw new RuleError("Esse arquivo não é um backup do app Cartão Fidelidade.");
  }

  const cfg = obj(data.cfg);
  const loyaltyTotal = Math.min(15, Math.max(3, Math.round(num(cfg.total) || 10)));
  const loyaltyReward = text(cfg.reward, 80) || "1 brinde grátis";
  const segment = (SEGMENTS as readonly string[]).includes(cfg.type as string) ? (cfg.type as Segment) : null;
  const notes: string[] = [];

  // Serviços / produtos com preço
  const prices = obj(cfg.prices);
  const serviceKeys = new Set<string>();
  const servicesPlan: ImportPlan["services"] = [];
  for (const s of list(cfg.services)) {
    const name = text(s, 60);
    if (!name || serviceKeys.has(searchKey(name))) continue;
    serviceKeys.add(searchKey(name));
    servicesPlan.push({ name, priceCents: cents(prices[name]) });
  }

  // Equipe
  const staffInfo = obj(cfg.staffInfo);
  const pros = new Map<string, ImportPlan["professionals"][number]>();
  const withFixed: string[] = [];
  for (const s of list(cfg.staff)) {
    const name = text(s, 40);
    if (!name || pros.has(searchKey(name))) continue;
    const info = obj(staffInfo[name]);
    const pct = Math.min(100, Math.max(0, Math.round(num(info.pct))));
    if (num(info.fix) > 0) withFixed.push(name);
    pros.set(searchKey(name), { name, commissionPercent: pct, active: true });
  }
  /** Quem aparece em atendimentos antigos mas saiu da equipe: entra inativo, para manter o histórico. */
  const professionalName = (v: unknown): string | null => {
    const name = text(v, 40);
    if (!name) return null;
    const k = searchKey(name);
    if (!pros.has(k)) pros.set(k, { name, commissionPercent: 0, active: false });
    return pros.get(k)!.name;
  };

  // Clientes e o histórico de atendimentos
  const customersPlan: PlanCustomer[] = [];
  const salesPlan: ImportPlan["sales"] = [];
  const keyOf = new Map<string, string>();
  const phones = new Set<string>();
  let visitsWithoutValue = 0;
  let clampedStamps = 0;
  let redeemed = 0;
  let badPhones = 0;
  let repeatedPhones = 0;

  list(data.customers).forEach((rawCustomer, index) => {
    const c = obj(rawCustomer);
    const key = `c${index}`;
    const oldId = text(c.id, 60);
    if (oldId && !keyOf.has(oldId)) keyOf.set(oldId, key);

    const extra: string[] = [];
    const typed = text(c.phone, 30);
    let phone = normalizePhone(typed);
    if (phone && !isValidPhone(phone)) {
      extra.push(`Telefone do app antigo: ${typed}`);
      phone = null;
      badPhones++;
    } else if (phone && phones.has(phone)) {
      extra.push(`Telefone repetido em outro cadastro: ${typed}`);
      phone = null;
      repeatedPhones++;
    }
    if (phone) phones.add(phone);

    redeemed += Math.max(0, Math.round(num(c.redeemed)));
    const rawStamps = Math.max(0, Math.round(num(c.stamps)));
    if (rawStamps > loyaltyTotal) clampedStamps++;

    let lastVisitAt: Date | null = null;
    let firstVisitAt: Date | null = null;
    for (const h of list(c.history)) {
      const entry = obj(h);
      const at = instant(entry.d);
      if (!at) continue;
      if (!lastVisitAt || at > lastVisitAt) lastVisitAt = at;
      if (!firstVisitAt || at < firstVisitAt) firstVisitAt = at;
      const total = cents(entry.v);
      if (total === 0) {
        visitsWithoutValue++;
        continue;
      }
      salesPlan.push({
        customerKey: key,
        professional: professionalName(entry.by),
        occurredAt: at,
        paymentMethod: PAYMENT[text(entry.pm, 10)] ?? "outro",
        totalCents: total,
        lines: linesFrom(entry.items, total, text(entry.s, 200) || "Atendimento"),
      });
    }

    customersPlan.push({
      key,
      name: titleCaseName(text(c.name, 80)) || "Cliente",
      phone,
      birthday: dayOf(c.bday),
      notes: extra.length ? extra.join("\n") : null,
      stamps: Math.min(rawStamps, loyaltyTotal),
      // Sem data de cadastro no app antigo, vale a primeira visita (senão o cliente apareceria como novo hoje).
      createdAt: instant(c.added) ?? firstVisitAt,
      lastVisitAt,
    });
  });

  // Agenda
  let orphanAppointments = 0;
  const appointmentsPlan: ImportPlan["appointments"] = [];
  for (const a of list(data.appts)) {
    const r = obj(a);
    const customerKey = keyOf.get(text(r.cid, 60));
    const day = dayOf(r.date);
    if (!customerKey || !day) {
      orphanAppointments++;
      continue;
    }
    appointmentsPlan.push({
      customerKey,
      professional: professionalName(r.by),
      serviceName: text(r.svc, 60) || "Atendimento",
      priceCents: cents(r.v),
      startsAt: localDateTime(day, timeOf(r.time)),
      status: APPOINTMENT_STATUS[text(r.st, 4)] ?? "scheduled",
    });
  }

  // Pedidos
  let orphanOrders = 0;
  const ordersPlan: ImportPlan["orders"] = [];
  for (const o of list(data.orders)) {
    const r = obj(o);
    const customerKey = keyOf.get(text(r.cid, 60));
    const day = dayOf(r.date);
    if (!customerKey || !day) {
      orphanOrders++;
      continue;
    }
    const itemsTotal = list(r.items).reduce<number>((s, i) => s + cents(obj(i).p) * Math.max(0, num(obj(i).q)), 0);
    const totalCents = cents(r.total) || Math.round(itemsTotal);
    const delivery = r.mode === "ent";
    ordersPlan.push({
      customerKey,
      fulfillment: delivery ? "delivery" : "pickup",
      address: delivery ? text(r.addr, 200) || null : null,
      scheduledFor: localDateTime(day, timeOf(r.time)),
      status: ORDER_STATUS[text(r.st, 4)] ?? "received",
      totalCents,
      notes: text(r.obs, 200) || null,
      lines: linesFrom(r.items, totalCents, "Pedido"),
    });
  }

  // Despesas: contas a pagar, pagamentos da equipe e compras de insumos
  const expensesPlan: ImportPlan["expenses"] = [];
  let receivables = 0;
  let recurring = 0;
  for (const b of list(data.bills)) {
    const r = obj(b);
    if (r.kind === "receber") {
      receivables++;
      continue;
    }
    const amountCents = cents(r.v);
    if (!amountCents) continue;
    const dueDate = dayOf(r.due) ?? today;
    const paidAt = instant(r.paidAt);
    if (r.rec) recurring++;
    const description = text(r.desc, 120) || "Conta";
    expensesPlan.push({
      description,
      category: guessCategory(description),
      amountCents,
      dueDate,
      paidOn: r.paid ? (paidAt ? localDay(paidAt) : dueDate) : null,
      professional: null,
    });
  }
  for (const p of list(data.pays)) {
    const r = obj(p);
    const amountCents = cents(r.v);
    const paidAt = instant(r.d);
    const month = typeof r.ym === "string" && isMonth(r.ym) ? r.ym : null;
    const dueDate = paidAt ? localDay(paidAt) : month ? `${month}-01` : null;
    if (!amountCents || !dueDate) continue;
    const name = professionalName(r.name);
    expensesPlan.push({
      description: ["Pagamento da equipe", name, month ? formatMonth(month) : null].filter(Boolean).join(" · "),
      category: "equipe",
      amountCents,
      dueDate,
      paidOn: dueDate,
      professional: name,
    });
  }
  for (const x of list(data.ins)) {
    const r = obj(x);
    const amountCents = cents(r.v);
    const day = dayOf(r.date);
    const name = text(r.name, 60);
    if (!amountCents || !day || !name) continue;
    const qty = num(r.qty);
    const supplier = text(r.sup, 60);
    expensesPlan.push({
      description: [`${name}${qty && qty !== 1 ? ` (${String(qty).replace(".", ",")} un.)` : ""}`, supplier]
        .filter(Boolean)
        .join(" · ")
        .slice(0, 120),
      category: "produtos",
      amountCents,
      dueDate: day,
      paidOn: day,
      professional: null,
    });
  }

  // Caixas fechados
  const cx = obj(data.cx);
  const cashPlan: ImportPlan["cash"] = [];
  for (const h of list(cx.hist).slice(-400)) {
    const r = obj(h);
    const openedAt = instant(r.openAt);
    const closedAt = instant(r.closeAt);
    if (!openedAt || !closedAt || closedAt < openedAt) continue;
    const expectedCents = cents(r.esp);
    const countedCents = cents(r.cont);
    cashPlan.push({
      openedAt,
      closedAt,
      openingCents: cents(r.fundo),
      expectedCents,
      countedCents,
      differenceCents: countedCents - expectedCents,
      sangriaCents: cents(r.sang),
      suprimentoCents: cents(r.supr),
    });
  }

  // O que a pessoa precisa saber antes de confirmar
  notes.push(
    `O cartão fidelidade passa a ter ${loyaltyTotal} carimbos e o brinde "${loyaltyReward}", como no app antigo.`,
  );
  notes.push(
    "Os clientes entram sem autorização para receber mensagens. Marque no cadastro de quem aceitar receber WhatsApp.",
  );
  if (visitsWithoutValue)
    notes.push(
      `${plural(visitsWithoutValue, "atendimento sem valor entra", "atendimentos sem valor entram")} só como data da última visita, não como venda.`,
    );
  if (clampedStamps)
    notes.push(
      `${plural(clampedStamps, "cliente tinha", "clientes tinham")} mais carimbos que o cartão comporta e ${clampedStamps === 1 ? "fica" : "ficam"} com o cartão completo.`,
    );
  if (redeemed)
    notes.push(
      `${plural(redeemed, "brinde já resgatado", "brindes já resgatados")} no app antigo não ${redeemed === 1 ? "aparece" : "aparecem"} no histórico dos clientes.`,
    );
  if (badPhones || repeatedPhones)
    notes.push(
      `${plural(badPhones + repeatedPhones, "telefone inválido ou repetido ficou", "telefones inválidos ou repetidos ficaram")} nas observações do cliente, fora do campo de telefone.`,
    );
  if (receivables)
    notes.push(`${plural(receivables, "conta a receber não foi trazida", "contas a receber não foram trazidas")}: o sistema novo controla só o que a loja paga.`);
  if (recurring)
    notes.push("Contas que se repetiam todo mês vêm só com os lançamentos que já existiam. Para os próximos meses, use \"Repetir todo mês\" em Finanças.");
  if (withFixed.length)
    notes.push(`O salário fixo de ${withFixed.join(", ")} não é trazido. Lance-o em Finanças como despesa da equipe.`);
  if (cx.cur)
    notes.push("O caixa que estava aberto no app antigo não é trazido. Abra o caixa no sistema novo com o troco que estiver na gaveta.");
  if (orphanAppointments)
    notes.push(`${plural(orphanAppointments, "horário sem cliente ou data válida foi ignorado", "horários sem cliente ou data válida foram ignorados")}.`);
  if (orphanOrders)
    notes.push(`${plural(orphanOrders, "pedido sem cliente ou data válida foi ignorado", "pedidos sem cliente ou data válida foram ignorados")}.`);
  notes.push("Fotos de clientes, logo, capa, cores e PIN do app antigo não são trazidos.");

  return {
    storeName: text(cfg.store, 60) || "Minha Loja",
    segment,
    exportedAt: instant(root.exportadoEm),
    loyaltyTotal,
    loyaltyReward,
    services: servicesPlan,
    professionals: [...pros.values()],
    customers: customersPlan,
    sales: salesPlan,
    appointments: appointmentsPlan,
    orders: ordersPlan,
    expenses: expensesPlan,
    cash: cashPlan,
    notes,
  };
}

// ---------- resumo para a tela ----------

export type ImportSummary = {
  backupStore: string;
  exportedAt: string | null;
  segmentWarning: string | null;
  /** Motivo que impede a importação nesta loja, se houver. */
  blocker: string | null;
  counts: {
    customers: number;
    sales: number;
    salesCents: number;
    appointments: number;
    orders: number;
    expenses: number;
    cashSessions: number;
    services: number;
    professionals: number;
  };
  notes: string[];
};

function summarize(plan: ImportPlan, storeSegment: Segment, blocker: string | null): ImportSummary {
  return {
    backupStore: plan.storeName,
    exportedAt: plan.exportedAt ? plan.exportedAt.toISOString() : null,
    segmentWarning:
      plan.segment && plan.segment !== storeSegment
        ? `O backup é de ${SEGMENT_INFO[plan.segment].label.toLowerCase()}, e esta loja está cadastrada como ${SEGMENT_INFO[storeSegment].label.toLowerCase()}.`
        : null,
    blocker,
    counts: {
      customers: plan.customers.length,
      sales: plan.sales.length,
      salesCents: plan.sales.reduce((s, x) => s + x.totalCents, 0),
      appointments: plan.appointments.length,
      orders: plan.orders.length,
      expenses: plan.expenses.length,
      cashSessions: plan.cash.length,
      services: plan.services.length,
      professionals: plan.professionals.length,
    },
    notes: plan.notes,
  };
}

/** A loja precisa estar sem movimento: importar por cima duplicaria clientes e vendas. */
async function blockerFor(db: Pick<Db, "select">, storeId: string): Promise<string | null> {
  const n = async (q: PromiseLike<{ n: number }[]>) => (await q)[0]?.n ?? 0;
  const [c, s, a, o, e, k] = await Promise.all([
    n(db.select({ n: count() }).from(customers).where(and(eq(customers.storeId, storeId), isNull(customers.deletedAt)))),
    n(db.select({ n: count() }).from(sales).where(eq(sales.storeId, storeId))),
    n(db.select({ n: count() }).from(appointments).where(eq(appointments.storeId, storeId))),
    n(db.select({ n: count() }).from(orders).where(eq(orders.storeId, storeId))),
    n(db.select({ n: count() }).from(expenses).where(and(eq(expenses.storeId, storeId), isNull(expenses.deletedAt)))),
    n(db.select({ n: count() }).from(cashSessions).where(eq(cashSessions.storeId, storeId))),
  ]);
  if (c + s + a + o + e + k === 0) return null;
  return "Esta loja já tem clientes ou movimento. A importação só pode ser feita numa loja nova, para não duplicar dados.";
}

async function storeSegment(db: Pick<Db, "select">, storeId: string): Promise<Segment> {
  const [s] = await db.select({ segment: stores.segment }).from(stores).where(eq(stores.id, storeId));
  if (!s) throw new RuleError("Loja não encontrada.");
  return s.segment;
}

export async function previewImport(db: Db, actor: Actor, raw: string): Promise<ImportSummary> {
  assertCan(actor, "settings.edit");
  const plan = parseBackup(raw);
  const [segment, blocker] = await Promise.all([storeSegment(db, actor.storeId), blockerFor(db, actor.storeId)]);
  return summarize(plan, segment, blocker);
}

// ---------- gravação ----------

async function inChunks<T>(rows: T[], write: (chunk: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += CHUNK) await write(rows.slice(i, i + CHUNK));
}

export async function importBackup(db: Db, actor: Actor, raw: string): Promise<ImportSummary> {
  assertCan(actor, "settings.edit");
  const plan = parseBackup(raw);
  const storeId = actor.storeId;

  return db.transaction(async (tx) => {
    // Trava a loja: duas importações ao mesmo tempo não passam juntas pela verificação.
    const [store] = await tx.select({ segment: stores.segment }).from(stores).where(eq(stores.id, storeId)).for("update");
    if (!store) throw new RuleError("Loja não encontrada.");
    const blocker = await blockerFor(tx, storeId);
    if (blocker) throw new RuleError(blocker);

    await tx
      .update(stores)
      .set({ loyaltyTotal: plan.loyaltyTotal, loyaltyReward: plan.loyaltyReward })
      .where(eq(stores.id, storeId));

    // Serviços: os que já existem (mesmo nome) ficam como estão.
    const existingServices = await tx
      .select({ id: services.id, name: services.name, durationMin: services.durationMin, sortOrder: services.sortOrder })
      .from(services)
      .where(eq(services.storeId, storeId));
    const serviceBy = new Map(existingServices.map((s) => [searchKey(s.name), s]));
    let order = Math.max(0, ...existingServices.map((s) => s.sortOrder));
    const newServices = plan.services
      .filter((s) => !serviceBy.has(searchKey(s.name)))
      .map((s) => ({ id: crypto.randomUUID(), storeId, name: s.name, priceCents: s.priceCents, sortOrder: ++order }));
    if (newServices.length) await tx.insert(services).values(newServices);
    for (const s of newServices) serviceBy.set(searchKey(s.name), { ...s, durationMin: null });
    const serviceId = (description: string) => serviceBy.get(searchKey(description))?.id ?? null;
    const minutesFor = (name: string) => serviceBy.get(searchKey(name))?.durationMin ?? DEFAULT_MINUTES;

    // Equipe
    const existingPros = await tx
      .select({ id: professionals.id, name: professionals.name, sortOrder: professionals.sortOrder })
      .from(professionals)
      .where(eq(professionals.storeId, storeId));
    const proBy = new Map(existingPros.map((p) => [searchKey(p.name), p.id]));
    let proOrder = Math.max(0, ...existingPros.map((p) => p.sortOrder));
    const newPros = plan.professionals
      .filter((p) => !proBy.has(searchKey(p.name)))
      .map((p) => ({ id: crypto.randomUUID(), storeId, ...p, sortOrder: ++proOrder }));
    if (newPros.length) await tx.insert(professionals).values(newPros);
    for (const p of newPros) proBy.set(searchKey(p.name), p.id);
    const proId = (name: string | null) => (name ? (proBy.get(searchKey(name)) ?? null) : null);

    // Clientes
    const customerId = new Map(plan.customers.map((c) => [c.key, crypto.randomUUID()]));
    await inChunks(plan.customers, (chunk) =>
      tx.insert(customers).values(
        chunk.map((c) => ({
          id: customerId.get(c.key)!,
          storeId,
          name: c.name,
          searchName: searchKey(c.name),
          phone: c.phone,
          birthday: c.birthday,
          notes: c.notes,
          stamps: c.stamps,
          lastVisitAt: c.lastVisitAt,
          ...(c.createdAt ? { createdAt: c.createdAt } : {}),
        })),
      ),
    );

    // Caixas (antes das vendas, para ligar cada venda ao turno em que aconteceu)
    const sessions = plan.cash.map((c) => ({ ...c, id: crypto.randomUUID() }));
    await inChunks(sessions, (chunk) =>
      tx.insert(cashSessions).values(
        chunk.map((c) => ({
          id: c.id,
          storeId,
          status: "closed" as const,
          openedAt: c.openedAt,
          openingCents: c.openingCents,
          closedAt: c.closedAt,
          countedCents: c.countedCents,
          expectedCents: c.expectedCents,
          differenceCents: c.differenceCents,
          closingNotes: "Importado do app antigo.",
          createdAt: c.openedAt,
        })),
      ),
    );
    const movements = sessions.flatMap((c) => [
      ...(c.sangriaCents
        ? [{ type: "sangria" as const, amountCents: c.sangriaCents, reason: "Total de sangrias do turno (app antigo)" }]
        : []),
      ...(c.suprimentoCents
        ? [{ type: "suprimento" as const, amountCents: c.suprimentoCents, reason: "Total de suprimentos do turno (app antigo)" }]
        : []),
    ].map((m) => ({ ...m, storeId, sessionId: c.id, createdAt: c.closedAt })));
    await inChunks(movements, (chunk) => tx.insert(cashMovements).values(chunk));
    const sessionAt = (at: Date) => sessions.find((s) => at >= s.openedAt && at <= s.closedAt)?.id ?? null;

    // Vendas
    const salesRows = plan.sales.map((s) => ({ ...s, id: crypto.randomUUID() }));
    await inChunks(salesRows, (chunk) =>
      tx.insert(sales).values(
        chunk.map((s) => ({
          id: s.id,
          storeId,
          customerId: customerId.get(s.customerKey)!,
          professionalId: proId(s.professional),
          cashSessionId: sessionAt(s.occurredAt),
          occurredAt: s.occurredAt,
          paymentMethod: s.paymentMethod,
          totalCents: s.totalCents,
          createdBy: actor.userId,
          createdAt: s.occurredAt,
        })),
      ),
    );
    const saleLines = salesRows.flatMap((s) =>
      s.lines.map((l, position) => ({ ...l, storeId, saleId: s.id, serviceId: serviceId(l.description), position })),
    );
    await inChunks(saleLines, (chunk) => tx.insert(saleItems).values(chunk));

    // Agenda
    await inChunks(plan.appointments, (chunk) =>
      tx.insert(appointments).values(
        chunk.map((a) => ({
          storeId,
          customerId: customerId.get(a.customerKey)!,
          professionalId: proId(a.professional),
          serviceId: serviceId(a.serviceName),
          serviceName: a.serviceName,
          priceCents: a.priceCents,
          startsAt: a.startsAt,
          endsAt: new Date(a.startsAt.getTime() + minutesFor(a.serviceName) * 60_000),
          status: a.status,
          createdBy: actor.userId,
        })),
      ),
    );

    // Pedidos
    const orderRows = plan.orders.map((o) => ({ ...o, id: crypto.randomUUID() }));
    await inChunks(orderRows, (chunk) =>
      tx.insert(orders).values(
        chunk.map((o) => ({
          id: o.id,
          storeId,
          customerId: customerId.get(o.customerKey)!,
          fulfillment: o.fulfillment,
          address: o.address,
          scheduledFor: o.scheduledFor,
          status: o.status,
          totalCents: o.totalCents,
          notes: o.notes,
          createdBy: actor.userId,
        })),
      ),
    );
    const orderLines = orderRows.flatMap((o) =>
      o.lines.map((l, position) => ({ ...l, storeId, orderId: o.id, serviceId: serviceId(l.description), position })),
    );
    await inChunks(orderLines, (chunk) => tx.insert(orderItems).values(chunk));

    // Despesas
    await inChunks(plan.expenses, (chunk) =>
      tx.insert(expenses).values(
        chunk.map((e) => ({
          storeId,
          description: e.description,
          category: e.category,
          amountCents: e.amountCents,
          dueDate: e.dueDate,
          paidOn: e.paidOn,
          professionalId: proId(e.professional),
          createdBy: actor.userId,
        })),
      ),
    );

    const summary = summarize(plan, store.segment, null);
    await audit(tx, {
      storeId,
      userId: actor.userId,
      action: "store.import",
      entity: "store",
      entityId: storeId,
      data: {
        backupStore: plan.storeName,
        exportedAt: summary.exportedAt,
        ...summary.counts,
        total: formatBRL(summary.counts.salesCents),
      },
    });
    return summary;
  });
}
