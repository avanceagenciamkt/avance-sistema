import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, asc, count, desc, eq, gt, gte, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import {
  DEFAULT_HOURS,
  freeStarts,
  MAX_DAYS_OPTIONS,
  NOTICE_OPTIONS,
  SLOT_OPTIONS,
  slugify,
  toMinutes,
  toTime,
  weekdayOf,
  type Busy,
} from "@/lib/booking";
import { addDays, dayRange, isDay, localDateTime, localDay } from "@/lib/dates";
import { isValidPhone, normalizePhone } from "@/lib/phone";
import { SEGMENT_INFO } from "@/lib/segments";
import { searchKey, titleCaseName } from "@/lib/text";
import { BLOCKING, lockStore } from "@/server/agenda";
import { audit } from "@/server/audit";
import type { Db } from "@/server/db/client";
import {
  appointments,
  bookingClosures,
  bookingSettings,
  customers,
  professionals,
  rateLimit,
  services,
  stores,
  type BookingSettings,
} from "@/server/db/schema";
import { assertCan, isUniqueViolation, RuleError, type Actor } from "@/server/errors";

type Reader = Pick<Db, "select">;

/** Horários futuros que um mesmo telefone pode ter em aberto pelo link. */
export const MAX_OPEN_PER_PHONE = 3;
const MAX_PER_IP_HOUR = 10;

const hash = (v: string) => createHash("sha256").update(v).digest("hex");

/* ---------------------------------------------------------------------------
 * Ajustes (dono)
 * ------------------------------------------------------------------------- */

export type BookingConfig = Omit<BookingSettings, "createdAt" | "updatedAt" | "storeId"> & { saved: boolean };

export async function getBookingConfig(db: Reader, store: { id: string; name: string }): Promise<BookingConfig> {
  const [row] = await db.select().from(bookingSettings).where(eq(bookingSettings.storeId, store.id));
  if (row) return { ...row, saved: true };
  return {
    saved: false,
    enabled: false,
    slug: slugify(store.name),
    hours: DEFAULT_HOURS,
    slotMin: 30,
    minNoticeMin: 60,
    maxDays: 30,
    autoConfirm: true,
    contactPhone: null,
  };
}

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Preencha os horários de funcionamento.");
const dayHours = z
  .object({ open: time, close: time, breakStart: time.nullable(), breakEnd: time.nullable() })
  .refine((d) => toMinutes(d.open) < toMinutes(d.close), "O horário de fechar precisa ser depois do de abrir.")
  .refine((d) => (d.breakStart === null) === (d.breakEnd === null), "Preencha o início e o fim do intervalo.")
  .refine(
    (d) =>
      d.breakStart === null ||
      d.breakEnd === null ||
      (toMinutes(d.breakStart) < toMinutes(d.breakEnd) &&
        toMinutes(d.breakStart) >= toMinutes(d.open) &&
        toMinutes(d.breakEnd) <= toMinutes(d.close)),
    "O intervalo precisa ficar dentro do expediente.",
  );

const settingsSchema = z.object({
  enabled: z.boolean(),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "No endereço, use só letras sem acento, números e hífen.")
    .min(3, "O endereço precisa ter pelo menos 3 letras.")
    .max(40, "O endereço pode ter até 40 letras."),
  hours: z.array(dayHours.nullable()).length(7),
  slotMin: z.number().refine((v) => SLOT_OPTIONS.includes(v), "Intervalo entre horários inválido."),
  minNoticeMin: z.number().refine((v) => NOTICE_OPTIONS.some((o) => o.value === v), "Antecedência inválida."),
  maxDays: z.number().refine((v) => MAX_DAYS_OPTIONS.includes(v), "Período inválido."),
  autoConfirm: z.boolean(),
  contactPhone: z
    .string()
    .transform((v) => normalizePhone(v))
    .refine((v) => v === null || isValidPhone(v), "WhatsApp da loja inválido. Use DDD + número."),
  /** Serviços que aparecem no link. */
  serviceIds: z.array(z.string()).max(200),
  /** Dias da semana em que cada profissional atende pelo link. */
  professionalDays: z.record(z.string(), z.array(z.number().int().min(0).max(6)).max(7)),
});

export type BookingSettingsInput = z.input<typeof settingsSchema>;

export async function saveBookingSettings(db: Db, actor: Actor, input: BookingSettingsInput) {
  assertCan(actor, "settings.edit");
  const r = settingsSchema.safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  const { serviceIds, professionalDays, ...set } = r.data;
  if (set.enabled && !set.hours.some(Boolean)) throw new RuleError("Marque pelo menos um dia de funcionamento.");
  try {
    await db.transaction(async (tx) => {
      const [store] = await tx.select({ segment: stores.segment }).from(stores).where(eq(stores.id, actor.storeId));
      if (!store || SEGMENT_INFO[store.segment].flow !== "agenda") {
        throw new RuleError("O agendamento online é para lojas que usam a Agenda.");
      }
      const all = await tx.select().from(services).where(eq(services.storeId, actor.storeId));
      if (set.enabled && !all.some((s) => s.active && serviceIds.includes(s.id))) {
        throw new RuleError("Escolha pelo menos um serviço para o link.");
      }
      for (const s of all) {
        const online = serviceIds.includes(s.id);
        // Inativos não aparecem na tela: mantêm a escolha anterior.
        if (s.active && s.onlineBooking !== online) {
          await tx.update(services).set({ onlineBooking: online }).where(eq(services.id, s.id));
        }
      }
      for (const [id, days] of Object.entries(professionalDays)) {
        await tx
          .update(professionals)
          .set({ bookingDays: [...new Set(days)].sort() })
          .where(and(eq(professionals.id, id), eq(professionals.storeId, actor.storeId)));
      }
      await tx
        .insert(bookingSettings)
        .values({ ...set, storeId: actor.storeId })
        .onConflictDoUpdate({ target: bookingSettings.storeId, set: { ...set, updatedAt: new Date() } });
      await audit(tx, {
        storeId: actor.storeId,
        userId: actor.userId,
        action: "booking.settings",
        entity: "store",
        entityId: actor.storeId,
        data: { enabled: set.enabled, slug: set.slug, autoConfirm: set.autoConfirm },
      });
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new RuleError("Este endereço já é de outra loja. Escolha outro.");
    throw err;
  }
}

export async function listClosures(db: Reader, storeId: string, today = localDay()) {
  return db
    .select({
      id: bookingClosures.id,
      professionalId: bookingClosures.professionalId,
      professionalName: professionals.name,
      startDay: bookingClosures.startDay,
      endDay: bookingClosures.endDay,
    })
    .from(bookingClosures)
    .leftJoin(professionals, eq(professionals.id, bookingClosures.professionalId))
    .where(and(eq(bookingClosures.storeId, storeId), gte(bookingClosures.endDay, today)))
    .orderBy(asc(bookingClosures.startDay));
}

export async function addClosure(
  db: Db,
  actor: Actor,
  input: { professionalId: string | null; startDay: string; endDay: string },
) {
  assertCan(actor, "settings.edit");
  const startDay = input.startDay;
  const endDay = input.endDay || startDay;
  if (!isDay(startDay) || !isDay(endDay)) throw new RuleError("Informe a data.");
  if (endDay < startDay) throw new RuleError("A data final precisa ser depois da inicial.");
  if (endDay < localDay()) throw new RuleError("Essa data já passou.");
  if (endDay > addDays(startDay, 366)) throw new RuleError("Use um período de até um ano.");
  if (input.professionalId) {
    const [p] = await db
      .select({ id: professionals.id })
      .from(professionals)
      .where(and(eq(professionals.id, input.professionalId), eq(professionals.storeId, actor.storeId)));
    if (!p) throw new RuleError("Profissional não encontrado.");
  }
  await db.insert(bookingClosures).values({ storeId: actor.storeId, professionalId: input.professionalId, startDay, endDay });
}

export async function removeClosure(db: Db, actor: Actor, id: string) {
  assertCan(actor, "settings.edit");
  await db.delete(bookingClosures).where(and(eq(bookingClosures.id, id), eq(bookingClosures.storeId, actor.storeId)));
}

/* ---------------------------------------------------------------------------
 * Página pública
 * ------------------------------------------------------------------------- */

/** Loja com o link ligado. Suspensa, desligada ou inexistente: null, sem dizer qual dos casos. */
export async function findBookingStore(db: Reader, slug: string) {
  if (!slug || slug.length > 40) return null;
  const [row] = await db
    .select({
      id: stores.id,
      name: stores.name,
      logo: stores.logo,
      accentColor: stores.accentColor,
      segment: stores.segment,
      settings: bookingSettings,
    })
    .from(bookingSettings)
    .innerJoin(stores, eq(stores.id, bookingSettings.storeId))
    .where(and(eq(bookingSettings.slug, slug.toLowerCase()), eq(bookingSettings.enabled, true), eq(stores.status, "active")));
  if (!row || SEGMENT_INFO[row.segment].flow !== "agenda") return null;
  return row;
}

export type BookingStore = NonNullable<Awaited<ReturnType<typeof findBookingStore>>>;

export async function bookingMenu(db: Reader, storeId: string) {
  const [svc, pros] = await Promise.all([
    db
      .select({ id: services.id, name: services.name, priceCents: services.priceCents, durationMin: services.durationMin })
      .from(services)
      .where(and(eq(services.storeId, storeId), eq(services.active, true), eq(services.onlineBooking, true)))
      .orderBy(asc(services.sortOrder), asc(services.name)),
    activePros(db, storeId),
  ]);
  return {
    services: svc.map((s) => ({ ...s, durationMin: s.durationMin ?? 30 })),
    // Quem não atende nenhum dia pelo link não aparece para o cliente.
    professionals: pros.filter((p) => !p.bookingDays || p.bookingDays.length).map((p) => ({ id: p.id, name: p.name })),
    hasTeam: pros.length > 0,
  };
}

function activePros(db: Reader, storeId: string) {
  return db
    .select({ id: professionals.id, name: professionals.name, bookingDays: professionals.bookingDays })
    .from(professionals)
    .where(and(eq(professionals.storeId, storeId), eq(professionals.active, true)))
    .orderBy(asc(professionals.sortOrder), asc(professionals.name));
}

type Column = { id: string | null; bookingDays: number[] | null };

/** Horários livres por dia e por profissional, entre `from` e `to` (inclusive). */
async function openings(
  db: Reader,
  store: { id: string; settings: BookingSettings },
  opts: { durationMin: number; professionalId: string | null; from: string; to: string; now: Date },
) {
  const { settings } = store;
  const { start } = dayRange(opts.from);
  const { end } = dayRange(opts.to);
  const [pros, busyRows, closures] = await Promise.all([
    activePros(db, store.id),
    db
      .select({ professionalId: appointments.professionalId, startsAt: appointments.startsAt, endsAt: appointments.endsAt })
      .from(appointments)
      .where(
        and(
          eq(appointments.storeId, store.id),
          lt(appointments.startsAt, end),
          gt(appointments.endsAt, start),
          inArray(appointments.status, BLOCKING),
        ),
      ),
    db
      .select()
      .from(bookingClosures)
      .where(and(eq(bookingClosures.storeId, store.id), gte(bookingClosures.endDay, opts.from))),
  ]);

  // Sem equipe cadastrada, a loja tem uma agenda só.
  let columns: Column[] = pros.length ? pros : [{ id: null, bookingDays: null }];
  if (opts.professionalId) columns = columns.filter((c) => c.id === opts.professionalId);

  const firstMoment = opts.now.getTime() + settings.minNoticeMin * 60_000;
  const days: Array<{ day: string; load: Map<string | null, number>; starts: Array<{ professionalId: string | null; min: number }> }> = [];
  for (let day = opts.from; day <= opts.to; day = addDays(day, 1)) {
    const weekday = weekdayOf(day);
    const midnight = dayRange(day).start.getTime();
    const closedFor = closures.filter((c) => c.startDay <= day && c.endDay >= day);
    const starts: Array<{ professionalId: string | null; min: number }> = [];
    const load = new Map<string | null, number>();
    for (const col of columns) {
      if (col.bookingDays && !col.bookingDays.includes(weekday)) continue;
      if (closedFor.some((c) => c.professionalId === null || c.professionalId === col.id)) continue;
      const busy: Busy[] = busyRows
        .filter((b) => b.professionalId === col.id)
        .map((b) => ({ start: (b.startsAt.getTime() - midnight) / 60_000, end: (b.endsAt.getTime() - midnight) / 60_000 }))
        .filter((b) => b.end > 0 && b.start < 1440);
      load.set(col.id, busy.length);
      for (const min of freeStarts({
        hours: settings.hours[weekday] ?? null,
        durationMin: opts.durationMin,
        slotMin: settings.slotMin,
        busy,
        earliest: Math.ceil((firstMoment - midnight) / 60_000),
      })) {
        starts.push({ professionalId: col.id, min });
      }
    }
    days.push({ day, starts, load });
  }
  return days;
}

async function onlineService(db: Reader, storeId: string, serviceId: string) {
  const [s] = await db
    .select()
    .from(services)
    .where(
      and(eq(services.id, serviceId), eq(services.storeId, storeId), eq(services.active, true), eq(services.onlineBooking, true)),
    );
  if (!s) throw new RuleError("Este serviço não está mais disponível. Atualize a página.");
  return s;
}

/** Dias do período com os horários livres de um serviço. `professionalId` null: qualquer profissional. */
export async function availability(
  db: Reader,
  store: BookingStore,
  input: { serviceId: string; professionalId: string | null },
  now: Date = new Date(),
) {
  const service = await onlineService(db, store.id, input.serviceId);
  const from = localDay(now);
  const days = await openings(db, store, {
    durationMin: service.durationMin ?? 30,
    professionalId: input.professionalId,
    from,
    to: addDays(from, store.settings.maxDays),
    now,
  });
  return days.map((d) => ({
    day: d.day,
    times: [...new Set(d.starts.map((s) => s.min))].sort((a, b) => a - b).map(toTime),
  }));
}

const bookingSchema = z.object({
  serviceId: z.string().min(1, "Escolha o serviço."),
  professionalId: z.string().min(1).nullable(),
  day: z.string().refine(isDay, "Escolha o dia."),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Escolha o horário."),
  name: z.string().trim().min(2, "Informe o seu nome.").max(80, "Use no máximo 80 letras no nome."),
  phone: z
    .string()
    .transform((v) => normalizePhone(v) ?? "")
    .refine(isValidPhone, "Informe o WhatsApp com DDD, ex.: (11) 98765-4321."),
  notes: z
    .string()
    .optional()
    .transform((v) => v?.trim() || null)
    .refine((v) => v === null || v.length <= 200, "Use no máximo 200 letras na observação."),
});

export type OnlineBookingInput = z.input<typeof bookingSchema>;

/** Conta tentativas por chave numa janela de tempo. Guardado no banco para valer em todos os servidores. */
async function hitLimit(db: Db, key: string, max: number, windowMs: number, now: Date) {
  const t = now.getTime();
  const expired = sql`${rateLimit.lastRequest} < ${t - windowMs}`;
  const [row] = await db
    .insert(rateLimit)
    .values({ id: crypto.randomUUID(), key, count: 1, lastRequest: t })
    .onConflictDoUpdate({
      target: rateLimit.key,
      set: {
        count: sql`case when ${expired} then 1 else ${rateLimit.count} + 1 end`,
        lastRequest: sql`case when ${expired} then ${t} else ${rateLimit.lastRequest} end`,
      },
    })
    .returning({ count: rateLimit.count });
  return row.count > max;
}

/**
 * Agendamento feito pelo próprio cliente, sem login. O horário é conferido de novo aqui, com a
 * loja travada: o que a tela mostrou pode ter sido ocupado nesse meio tempo.
 */
export async function createOnlineBooking(
  db: Db,
  store: BookingStore,
  input: OnlineBookingInput,
  meta: { ip: string | null; now?: Date },
) {
  const now = meta.now ?? new Date();
  const r = bookingSchema.safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  const data = r.data;
  if (meta.ip && (await hitLimit(db, `booking:${hash(`${store.id}:${meta.ip}`)}`, MAX_PER_IP_HOUR, 3_600_000, now))) {
    throw new RuleError("Muitos agendamentos em pouco tempo. Aguarde um pouco ou fale com a loja.");
  }
  const today = localDay(now);
  if (data.day < today || data.day > addDays(today, store.settings.maxDays)) {
    throw new RuleError("Esta data não está disponível. Escolha outra.");
  }

  return db.transaction(async (tx) => {
    await lockStore(tx, store.id);
    const service = await onlineService(tx, store.id, data.serviceId);
    const durationMin = service.durationMin ?? 30;
    const [opening] = await openings(tx, store, {
      durationMin,
      professionalId: data.professionalId,
      from: data.day,
      to: data.day,
      now,
    });
    // "Qualquer profissional": vai para quem tem menos atendimentos no dia.
    const [slot] = opening.starts
      .filter((s) => s.min === toMinutes(data.time))
      .sort((a, b) => (opening.load.get(a.professionalId) ?? 0) - (opening.load.get(b.professionalId) ?? 0));
    if (!slot) throw new RuleError("Este horário acabou de ser ocupado. Escolha outro.");

    const name = titleCaseName(data.name);
    const samePhone = and(eq(customers.storeId, store.id), eq(customers.phone, data.phone), isNull(customers.deletedAt));
    let [customer] = await tx.select({ id: customers.id, name: customers.name }).from(customers).where(samePhone);
    if (!customer) {
      // Se a equipe cadastrar o mesmo telefone neste instante, aproveita o cadastro dela.
      await tx
        .insert(customers)
        .values({ storeId: store.id, name, searchName: searchKey(name), phone: data.phone })
        .onConflictDoNothing();
      [customer] = await tx.select({ id: customers.id, name: customers.name }).from(customers).where(samePhone);
    }
    const [open] = await tx
      .select({ n: count() })
      .from(appointments)
      .where(
        and(
          eq(appointments.storeId, store.id),
          eq(appointments.customerId, customer.id),
          eq(appointments.source, "online"),
          inArray(appointments.status, ["scheduled", "confirmed"]),
          gt(appointments.startsAt, now),
        ),
      );
    if (open.n >= MAX_OPEN_PER_PHONE) {
      throw new RuleError(`Este telefone já tem ${MAX_OPEN_PER_PHONE} horários marcados. Para marcar mais, fale com a loja.`);
    }

    // O cadastro da loja não muda pelo link; a diferença de nome fica anotada para a equipe conferir.
    const informed = searchKey(customer.name) === searchKey(name) ? null : `Nome informado no link: ${name}`;
    const startsAt = localDateTime(data.day, data.time);
    const token = randomBytes(24).toString("base64url");
    const [row] = await tx
      .insert(appointments)
      .values({
        storeId: store.id,
        customerId: customer.id,
        professionalId: slot.professionalId,
        serviceId: service.id,
        serviceName: service.name,
        priceCents: service.priceCents,
        startsAt,
        endsAt: new Date(startsAt.getTime() + durationMin * 60_000),
        notes: [data.notes, informed].filter(Boolean).join("\n") || null,
        source: "online",
        awaitingApproval: !store.settings.autoConfirm,
        publicTokenHash: hash(token),
      })
      .returning({ id: appointments.id });
    return { id: row.id, token };
  });
}

/** O horário do cliente, pelo código que só ele recebeu. */
export async function findOnlineBooking(db: Reader, storeId: string, token: string) {
  if (!token || token.length > 100) return null;
  const [row] = await db
    .select({ appointment: appointments, professionalName: professionals.name })
    .from(appointments)
    .leftJoin(professionals, eq(professionals.id, appointments.professionalId))
    .where(and(eq(appointments.storeId, storeId), eq(appointments.publicTokenHash, hash(token))));
  return row ?? null;
}

export async function cancelOnlineBooking(db: Db, storeId: string, token: string, now: Date = new Date()) {
  return db.transaction(async (tx) => {
    const row = await findOnlineBooking(tx, storeId, token);
    if (!row) throw new RuleError("Horário não encontrado.");
    const a = row.appointment;
    if (a.startsAt <= now) throw new RuleError("Este horário já passou. Fale com a loja.");
    const done = await tx
      .update(appointments)
      .set({ status: "canceled", awaitingApproval: false })
      .where(and(eq(appointments.id, a.id), inArray(appointments.status, ["scheduled", "confirmed"])))
      .returning({ id: appointments.id });
    if (!done.length) throw new RuleError("Este horário já foi cancelado ou encerrado.");
    await audit(tx, {
      storeId,
      userId: null,
      action: "appointment.cancel_online",
      entity: "appointment",
      entityId: a.id,
      data: { startsAt: a.startsAt.toISOString(), service: a.serviceName },
    });
  });
}

/* ---------------------------------------------------------------------------
 * Para a equipe: o que chegou pelo link
 * ------------------------------------------------------------------------- */

/** Pedidos esperando resposta e, depois deles, o movimento do link nas últimas 24 horas. */
export async function onlineInbox(db: Reader, storeId: string, now: Date = new Date()) {
  const dayAgo = new Date(now.getTime() - 86_400_000);
  const rows = await db
    .select({
      appointment: appointments,
      customerName: customers.name,
      customerPhone: customers.phone,
      professionalName: professionals.name,
    })
    .from(appointments)
    .innerJoin(customers, eq(customers.id, appointments.customerId))
    .leftJoin(professionals, eq(professionals.id, appointments.professionalId))
    .where(
      and(
        eq(appointments.storeId, storeId),
        eq(appointments.source, "online"),
        gt(appointments.startsAt, now),
        ne(appointments.status, "done"),
        or(eq(appointments.awaitingApproval, true), gte(appointments.createdAt, dayAgo), gte(appointments.updatedAt, dayAgo)),
      ),
    )
    .orderBy(desc(appointments.awaitingApproval), asc(appointments.startsAt))
    .limit(50);
  return rows;
}

export async function countAwaiting(db: Reader, storeId: string, now: Date = new Date()) {
  const [r] = await db
    .select({ n: count() })
    .from(appointments)
    .where(and(eq(appointments.storeId, storeId), eq(appointments.awaitingApproval, true), gt(appointments.startsAt, now)));
  return r.n;
}
