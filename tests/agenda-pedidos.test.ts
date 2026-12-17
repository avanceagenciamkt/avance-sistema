import { asc, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { addDays, localDay, localTime } from "@/lib/dates";
import {
  appointmentsOfDay,
  completeAppointment,
  createAppointment,
  setAppointmentStatus,
  updateAppointment,
} from "@/server/agenda";
import { listServices } from "@/server/catalog";
import { createCustomer } from "@/server/customers";
import type { Db } from "@/server/db/client";
import { appointments, saleItems, sales, type Service } from "@/server/db/schema";
import type { Actor } from "@/server/errors";
import { completeOrder, createOrder, ordersOfDay, setOrderStatus } from "@/server/orders";
import { createStoreForUser } from "@/server/stores";
import { listProfessionals, saveProfessional } from "@/server/team";
import { createUser, testDb } from "./helpers";

let db: Db;
let barber: Actor;
let barberStaff: Actor;
let food: Actor;
let other: Actor;
let corte: Service;
let ana: string;
let bruno: string;
let customerId: string;
const tomorrow = () => addDays(localDay(), 1);

beforeAll(async () => {
  db = await testDb();
  const u = await createUser(db, "Dono");
  const s = await createStoreForUser(db, u.id, { storeName: "Barbearia", segment: "barbearia" });
  barber = { storeId: s.id, userId: u.id, role: "owner" };
  const st = await createUser(db, "Atendente");
  barberStaff = { storeId: s.id, userId: st.id, role: "staff" };
  const f = await createUser(db, "Dona assados");
  const fs = await createStoreForUser(db, f.id, { storeName: "Assados", segment: "assados" });
  food = { storeId: fs.id, userId: f.id, role: "owner" };
  const o = await createUser(db, "Outro");
  const os = await createStoreForUser(db, o.id, { storeName: "Outra", segment: "barbearia" });
  other = { storeId: os.id, userId: o.id, role: "owner" };

  corte = (await listServices(db, barber.storeId)).find((x) => x.name === "Corte")!;
  ana = (await saveProfessional(db, barber, null, { name: "Ana" })).id;
  bruno = (await saveProfessional(db, barber, null, { name: "Bruno" })).id;
  customerId = (await createCustomer(db, barber, { name: "Cliente Agenda" })).id;
});

const book = (time: string, professionalId: string | null = ana, actor = barber, day = tomorrow()) =>
  createAppointment(db, actor, { customerId, serviceId: corte.id, professionalId, day, time });

describe("profissionais", () => {
  it("só o dono cadastra; lista só os da loja", async () => {
    await expect(saveProfessional(db, barberStaff, null, { name: "Carlos" })).rejects.toThrow(/permissão/);
    expect((await listProfessionals(db, barber.storeId)).map((p) => p.name)).toEqual(["Ana", "Bruno"]);
    expect(await listProfessionals(db, other.storeId)).toHaveLength(0);
  });
});

describe("agenda", () => {
  it("guarda preço e duração do serviço e exige profissional quando a loja tem equipe", async () => {
    const a = await book("09:00");
    expect(a.priceCents).toBe(corte.priceCents);
    expect((a.endsAt.getTime() - a.startsAt.getTime()) / 60000).toBe(corte.durationMin);
    await expect(book("15:00", null)).rejects.toThrow(/Escolha o profissional/);
  });

  it("bloqueia conflito no mesmo profissional e libera em outro", async () => {
    await expect(book("09:15")).rejects.toThrow(/Horário ocupado: Cliente Agenda às 09:00/);
    await expect(book("09:15", bruno)).resolves.toBeTruthy();
    // encostado no fim (09:30) não é conflito
    await expect(book("09:30")).resolves.toBeTruthy();
  });

  it("cancelado libera o horário", async () => {
    const a = await book("11:00");
    await setAppointmentStatus(db, barberStaff, a.id, "canceled");
    await expect(book("11:00")).resolves.toBeTruthy();
  });

  it("não agenda no passado nem com cliente, serviço ou profissional de outra loja", async () => {
    await expect(book("09:00", ana, barber, addDays(localDay(), -1))).rejects.toThrow(/já passou/);
    const theirs = await createCustomer(db, other, { name: "Deles" });
    await expect(
      createAppointment(db, barber, { customerId: theirs.id, serviceId: corte.id, professionalId: ana, day: tomorrow(), time: "18:00" }),
    ).rejects.toThrow(/Cliente não encontrado/);
    await expect(
      createAppointment(db, other, { customerId: theirs.id, serviceId: corte.id, professionalId: null, day: tomorrow(), time: "18:00" }),
    ).rejects.toThrow(/Serviço não encontrado/);
  });

  it("remarcar checa conflito e volta para 'agendado' se mudar o horário", async () => {
    const a = await book("14:00");
    await setAppointmentStatus(db, barber, a.id, "confirmed");
    await expect(
      updateAppointment(db, barber, a.id, { customerId, serviceId: corte.id, professionalId: ana, day: tomorrow(), time: "09:10" }),
    ).rejects.toThrow(/ocupado/);
    const moved = await updateAppointment(db, barber, a.id, {
      customerId,
      serviceId: corte.id,
      professionalId: ana,
      day: tomorrow(),
      time: "16:00",
    });
    expect(moved.status).toBe("scheduled");
  });

  it("falta só depois do horário; concluir só até hoje", async () => {
    const future = await book("17:00");
    await expect(setAppointmentStatus(db, barber, future.id, "no_show")).rejects.toThrow(/depois do horário/);
    await expect(completeAppointment(db, barber, future.id, { paymentMethod: "pix", giveStamp: true })).rejects.toThrow(
      /futuro/,
    );
  });

  it("concluir gera a venda na data e hora do agendamento, com profissional e carimbo, uma vez só", async () => {
    const today = localDay();
    const a = await createAppointment(db, barberStaff, {
      customerId,
      serviceId: corte.id,
      professionalId: bruno,
      day: today,
      time: "00:01",
    });
    const r = await completeAppointment(db, barberStaff, a.id, { paymentMethod: "dinheiro", giveStamp: true });
    expect(r).toMatchObject({ totalCents: corte.priceCents, stamped: true });
    const [sale] = await db.select().from(sales).where(eq(sales.id, r.saleId));
    expect(sale.occurredAt.getTime()).toBe(a.startsAt.getTime());
    expect(localTime(sale.occurredAt)).toBe("00:01");
    expect(sale.professionalId).toBe(bruno);
    const [after] = await db.select().from(appointments).where(eq(appointments.id, a.id));
    expect(after).toMatchObject({ status: "done", saleId: r.saleId });
    await expect(completeAppointment(db, barber, a.id, { paymentMethod: "pix", giveStamp: true })).rejects.toThrow(
      /já foi concluído/,
    );
    // marcar falta num horário passado funciona
    const b = await createAppointment(db, barber, { customerId, serviceId: corte.id, professionalId: ana, day: today, time: "00:02" });
    await expect(setAppointmentStatus(db, barber, b.id, "no_show")).resolves.toMatchObject({ status: "no_show" });
  });

  it("a agenda do dia mostra só a própria loja", async () => {
    expect((await appointmentsOfDay(db, barber.storeId, tomorrow())).length).toBeGreaterThan(0);
    expect(await appointmentsOfDay(db, other.storeId, tomorrow())).toHaveLength(0);
  });
});

describe("pedidos", () => {
  let foodCustomer: string;
  let frango: Service;
  beforeAll(async () => {
    foodCustomer = (await createCustomer(db, food, { name: "Cliente Pedido" })).id;
    frango = (await listServices(db, food.storeId)).find((x) => x.name === "Frango assado")!;
  });

  const order = (extra: Partial<Parameters<typeof createOrder>[2]> = {}) =>
    createOrder(db, food, {
      customerId: foodCustomer,
      items: [
        { serviceId: frango.id, quantity: 2 },
        { description: "Molho extra", unitPriceCents: 300, quantity: 1 },
      ],
      fulfillment: "pickup",
      day: localDay(),
      time: "12:00",
      ...extra,
    });

  it("total = itens com preço do cadastro + taxa só na entrega", async () => {
    const p = await order({ deliveryFee: "8,00" });
    expect(p.totalCents).toBe(frango.priceCents * 2 + 300);
    expect(p.deliveryFeeCents).toBe(0);
    const d = await order({ fulfillment: "delivery", address: "Rua das Flores, 10", deliveryFee: "8,00" });
    expect(d.totalCents).toBe(frango.priceCents * 2 + 300 + 800);
  });

  it("entrega exige endereço; data passada não", async () => {
    await expect(order({ fulfillment: "delivery", address: "" })).rejects.toThrow(/endereço/);
    await expect(order({ day: addDays(localDay(), -1) })).rejects.toThrow(/já passou/);
  });

  it("segue a ordem recebido → em preparo → pronto; não pula etapa", async () => {
    const p = await order();
    await expect(setOrderStatus(db, food, p.id, "ready")).rejects.toThrow(/Recarregue/);
    await setOrderStatus(db, food, p.id, "preparing");
    await expect(setOrderStatus(db, food, p.id, "ready")).resolves.toMatchObject({ status: "ready" });
  });

  it("entregar gera a venda com itens e taxa; cancelado não entrega", async () => {
    const d = await order({ fulfillment: "delivery", address: "Rua das Flores, 10", deliveryFee: "8" });
    const r = await completeOrder(db, food, d.id, { paymentMethod: "pix", giveStamp: false });
    expect(r.totalCents).toBe(d.totalCents);
    const items = await db
      .select()
      .from(saleItems)
      .where(eq(saleItems.saleId, r.saleId))
      .orderBy(asc(saleItems.position));
    // Na ordem em que foram lançados, com a taxa no fim.
    expect(items.map((i) => i.description)).toEqual(["Frango assado", "Molho extra", "Taxa de entrega"]);
    await expect(completeOrder(db, food, d.id, { paymentMethod: "pix", giveStamp: false })).rejects.toThrow(/já foi entregue/);

    const c = await order();
    await setOrderStatus(db, food, c.id, "canceled");
    await expect(completeOrder(db, food, c.id, { paymentMethod: "pix", giveStamp: false })).rejects.toThrow(/cancelado/);
  });

  it("outra loja não vê nem mexe nos pedidos", async () => {
    const p = await order();
    await expect(setOrderStatus(db, other, p.id, "canceled")).rejects.toThrow(/não encontrado/);
    expect(await ordersOfDay(db, other.storeId, localDay())).toHaveLength(0);
    const list = await ordersOfDay(db, food.storeId, localDay());
    expect(list.find((x) => x.order.id === p.id)?.items.map((i) => i.description)).toEqual(["Frango assado", "Molho extra"]);
  });
});
