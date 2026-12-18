import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_HOURS, freeStarts, slugify, toTime, weekdayOf } from "@/lib/booking";
import { addDays, localDateTime } from "@/lib/dates";
import { createAppointment, setAppointmentStatus } from "@/server/agenda";
import {
  addClosure,
  availability,
  cancelOnlineBooking,
  countAwaiting,
  createOnlineBooking,
  findBookingStore,
  findOnlineBooking,
  onlineInbox,
  saveBookingSettings,
  type BookingSettingsInput,
} from "@/server/booking";
import { createCustomer } from "@/server/customers";
import type { Db } from "@/server/db/client";
import { appointments, customers, services, stores } from "@/server/db/schema";
import type { Actor } from "@/server/errors";
import { createStoreForUser } from "@/server/stores";
import { saveProfessional } from "@/server/team";
import { createUser, testDb } from "./helpers";

describe("cálculo de horários", () => {
  const hours = { open: "09:00", close: "12:00", breakStart: null, breakEnd: null };
  it("só oferece onde o atendimento inteiro cabe", () => {
    const base = { hours, durationMin: 50, slotMin: 30, earliest: 0 };
    expect(freeStarts({ ...base, busy: [] }).map(toTime)).toEqual(["09:00", "09:30", "10:00", "10:30", "11:00"]);
    // Ocupado 10:00–10:30: 09:30 (até 10:20) não cabe; 10:30 encosta e pode.
    expect(freeStarts({ ...base, busy: [{ start: 600, end: 630 }] }).map(toTime)).toEqual(["09:00", "10:30", "11:00"]);
    expect(freeStarts({ ...base, busy: [], earliest: 601 }).map(toTime)).toEqual(["10:30", "11:00"]);
  });
  it("respeita intervalo e dia fechado", () => {
    const withBreak = { ...hours, breakStart: "10:00", breakEnd: "11:00" };
    expect(freeStarts({ hours: withBreak, durationMin: 30, slotMin: 30, busy: [], earliest: 0 }).map(toTime)).toEqual([
      "09:00",
      "09:30",
      "11:00",
      "11:30",
    ]);
    expect(freeStarts({ hours: null, durationMin: 30, slotMin: 30, busy: [], earliest: 0 })).toEqual([]);
  });
  it("endereço e dia da semana", () => {
    expect(slugify("Barbearia do Zé & Cia.")).toBe("barbearia-do-ze-cia");
    expect(weekdayOf("2026-12-20")).toBe(0);
  });
});

describe("agendamento pelo link", () => {
  let db: Db;
  let owner: Actor;
  let corte: string;
  let ana: string;
  let bia: string;
  let settings: BookingSettingsInput;
  // Uma segunda-feira futura; "agora" é fixo no domingo anterior. A regra da equipe usa o relógio real.
  let monday: string;
  let now: Date;
  const store = async () => (await findBookingStore(db, "navalha"))!;
  const book = async (over: Partial<Parameters<typeof createOnlineBooking>[2]> = {}) =>
    createOnlineBooking(
      db,
      await store(),
      { serviceId: corte, professionalId: null, day: monday, time: "09:00", name: "joão silva", phone: "(11) 98888-0001", ...over },
      { ip: null, now },
    );

  beforeAll(async () => {
    db = await testDb();
    const u = await createUser(db, "Dono");
    const s = await createStoreForUser(db, u.id, { storeName: "Navalha", segment: "barbearia" });
    owner = { storeId: s.id, userId: u.id, role: "owner" };
    const list = await db.select().from(services).where(eq(services.storeId, s.id));
    corte = list.find((x) => x.name === "Corte")!.id;
    ana = (await saveProfessional(db, owner, null, { name: "Ana", active: true })).id;
    bia = (await saveProfessional(db, owner, null, { name: "Bia", active: true })).id;
    monday = addDays(new Date().toISOString().slice(0, 10), 8);
    while (weekdayOf(monday) !== 1) monday = addDays(monday, 1);
    now = localDateTime(addDays(monday, -1), "12:00");
    settings = {
      enabled: true,
      slug: "navalha",
      hours: DEFAULT_HOURS.map((h) => (h ? { ...h, close: "12:00" } : null)),
      slotMin: 30,
      minNoticeMin: 60,
      maxDays: 15,
      autoConfirm: true,
      contactPhone: "11 3333-4444",
      serviceIds: [corte],
      professionalDays: { [ana]: [1, 2, 3, 4, 5, 6], [bia]: [1] },
    };
  });

  it("só o dono configura; desligado, suspenso ou inexistente não abre", async () => {
    await expect(saveBookingSettings(db, { ...owner, role: "manager" }, settings)).rejects.toThrow(/permissão/);
    await expect(saveBookingSettings(db, owner, { ...settings, hours: Array(7).fill(null) })).rejects.toThrow(/dia/);
    await expect(saveBookingSettings(db, owner, { ...settings, serviceIds: [] })).rejects.toThrow(/serviço/);
    await saveBookingSettings(db, owner, { ...settings, enabled: false });
    expect(await findBookingStore(db, "navalha")).toBeNull();
    await saveBookingSettings(db, owner, settings);
    expect((await store()).name).toBe("Navalha");
    await db.update(stores).set({ status: "suspended" }).where(eq(stores.id, owner.storeId));
    expect(await findBookingStore(db, "navalha")).toBeNull();
    await db.update(stores).set({ status: "active" }).where(eq(stores.id, owner.storeId));
    expect(await findBookingStore(db, "outra")).toBeNull();
  });

  it("dois negócios não usam o mesmo endereço, e assados não tem agenda", async () => {
    const u = await createUser(db, "Outro");
    const s2 = await createStoreForUser(db, u.id, { storeName: "B", segment: "salao" });
    const svc = await db.select().from(services).where(eq(services.storeId, s2.id));
    const other: Actor = { storeId: s2.id, userId: u.id, role: "owner" };
    const base = { ...settings, serviceIds: [svc[0].id], professionalDays: {} };
    await expect(saveBookingSettings(db, other, base)).rejects.toThrow(/outra loja/);
    const s3 = await createStoreForUser(db, u.id, { storeName: "C", segment: "assados" });
    await expect(saveBookingSettings(db, { ...other, storeId: s3.id }, { ...base, slug: "c-loja" })).rejects.toThrow(/Agenda/);
  });

  it("mostra domingo fechado e respeita o dia de cada profissional", async () => {
    const days = await availability(db, await store(), { serviceId: corte, professionalId: null }, now);
    expect(days[0].times).toEqual([]);
    expect(days[1].day).toBe(monday);
    expect(days[1].times).toHaveLength(6);
    const soBia = await availability(db, await store(), { serviceId: corte, professionalId: bia }, now);
    expect(soBia[1].times).toHaveLength(6);
    expect(soBia[2].times).toEqual([]);
  });

  it("marca, cria o cliente e distribui entre os profissionais até lotar o horário", async () => {
    const a = await book();
    const b = await book({ phone: "11988880002", name: "Maria" });
    const rows = await db.select().from(appointments).where(eq(appointments.storeId, owner.storeId));
    expect(new Set(rows.map((r) => r.professionalId))).toEqual(new Set([ana, bia]));
    expect(rows.every((r) => r.source === "online" && r.status === "scheduled" && !r.awaitingApproval)).toBe(true);
    await expect(book({ phone: "11988880003", name: "Zeca" })).rejects.toThrow(/ocupado/);
    const [c] = await db
      .select()
      .from(customers)
      .where(and(eq(customers.storeId, owner.storeId), eq(customers.phone, "11988880001")));
    expect(c.name).toBe("João Silva");
    expect(c.marketingConsent).toBe(false);

    // O código abre só o próprio horário, e só na loja certa.
    expect((await findOnlineBooking(db, owner.storeId, a.token))?.appointment.id).toBe(a.id);
    expect(await findOnlineBooking(db, "outra-loja", a.token)).toBeNull();
    expect(await findOnlineBooking(db, owner.storeId, "chute")).toBeNull();

    // Cancelar libera o horário; não dá para cancelar duas vezes nem depois da hora.
    await expect(cancelOnlineBooking(db, owner.storeId, b.token, localDateTime(monday, "09:10"))).rejects.toThrow(/passou/);
    await cancelOnlineBooking(db, owner.storeId, b.token, now);
    await expect(cancelOnlineBooking(db, owner.storeId, b.token, now)).rejects.toThrow(/já foi/);
    await book({ phone: "11988880003", name: "Zeca" });
  });

  it("não agenda fora do expediente, do período, da antecedência ou em serviço fora do link", async () => {
    await expect(book({ time: "12:00" })).rejects.toThrow(/ocupado/);
    await expect(book({ time: "09:07" })).rejects.toThrow(/ocupado/);
    await expect(book({ day: addDays(monday, 40) })).rejects.toThrow(/data/);
    await expect(book({ day: addDays(monday, -2) })).rejects.toThrow(/data/);
    await expect(book({ phone: "123" })).rejects.toThrow(/WhatsApp/);
    const [barba] = await db.select().from(services).where(and(eq(services.storeId, owner.storeId), eq(services.name, "Barba")));
    await expect(book({ serviceId: barba.id })).rejects.toThrow(/disponível/);
    const sameDay = localDateTime(monday, "10:15");
    const days = await availability(db, await store(), { serviceId: corte, professionalId: null }, sameDay);
    expect(days[0].times).toEqual(["11:30"]);
  });

  it("não duplica nem altera o cliente já cadastrado; anota o nome diferente", async () => {
    const c = await createCustomer(db, owner, { name: "Carlos Souza", phone: "11977770000" });
    const { id } = await book({ name: "Carlinhos", phone: "11977770000", time: "10:00" });
    const [a] = await db.select().from(appointments).where(eq(appointments.id, id));
    expect(a.customerId).toBe(c.id);
    expect(a.notes).toContain("Carlinhos");
    const [after] = await db.select().from(customers).where(eq(customers.id, c.id));
    expect(after.name).toBe("Carlos Souza");
  });

  it("horário marcado pela equipe some do link, e folga fecha o dia", async () => {
    const tue = addDays(monday, 1);
    const c = await createCustomer(db, owner, { name: "Dora" });
    await createAppointment(db, owner, { customerId: c.id, serviceId: corte, professionalId: ana, day: tue, time: "09:00" });
    let days = await availability(db, await store(), { serviceId: corte, professionalId: null }, now);
    expect(days[2].times[0]).toBe("09:30");
    await addClosure(db, owner, { professionalId: ana, startDay: tue, endDay: "" });
    days = await availability(db, await store(), { serviceId: corte, professionalId: null }, now);
    expect(days[2].times).toEqual([]);
    expect(days[3].times.length).toBeGreaterThan(0);
    await addClosure(db, owner, { professionalId: null, startDay: addDays(monday, 2), endDay: addDays(monday, 3) });
    days = await availability(db, await store(), { serviceId: corte, professionalId: null }, now);
    expect(days[3].times).toEqual([]);
    expect(days[4].times).toEqual([]);
  });

  it("limita horários por telefone e tentativas por aparelho", async () => {
    const fri = addDays(monday, 4);
    const phone = "11966660000";
    for (const time of ["09:00", "09:30", "10:00"]) await book({ day: fri, time, phone, name: "Insistente" });
    await expect(book({ day: fri, time: "10:30", phone })).rejects.toThrow(/já tem 3/);
    const s = await store();
    const bad = { serviceId: "x", professionalId: null, day: fri, time: "11:00", name: "Robô", phone: "11955550000" };
    for (let i = 0; i < 10; i++) await expect(createOnlineBooking(db, s, bad, { ip: "1.2.3.4", now })).rejects.toThrow(/serviço/);
    await expect(createOnlineBooking(db, s, bad, { ip: "1.2.3.4", now })).rejects.toThrow(/Muitos/);
    const later = new Date(now.getTime() + 2 * 3_600_000);
    await expect(createOnlineBooking(db, s, bad, { ip: "1.2.3.4", now: later })).rejects.toThrow(/serviço/);
  });

  it("dois clientes ao mesmo tempo: só um fica com o horário", async () => {
    const sat = addDays(monday, 5);
    const r = await Promise.allSettled([
      book({ day: sat, time: "09:00", phone: "11944440001" }),
      book({ day: sat, time: "09:00", phone: "11944440002" }),
    ]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  });

  it("com aprovação, fica esperando a loja responder e já segura o horário", async () => {
    await saveBookingSettings(db, owner, { ...settings, autoConfirm: false });
    const sat = addDays(monday, 5);
    const { id } = await book({ day: sat, time: "10:00", phone: "11933330001" });
    expect(await countAwaiting(db, owner.storeId, now)).toBe(1);
    expect((await onlineInbox(db, owner.storeId, now))[0].appointment.id).toBe(id);
    await expect(book({ day: sat, time: "10:00", phone: "11933330002" })).rejects.toThrow(/ocupado/);
    await setAppointmentStatus(db, owner, id, "confirmed");
    expect(await countAwaiting(db, owner.storeId, now)).toBe(0);
  });
});
