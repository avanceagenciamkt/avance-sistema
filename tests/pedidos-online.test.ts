import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_HOURS, weekdayOf } from "@/lib/booking";
import { addDays, localDateTime, localDay } from "@/lib/dates";
import { addClosure, findBookingStore, saveBookingSettings } from "@/server/booking";
import { createCustomer } from "@/server/customers";
import type { Db } from "@/server/db/client";
import { customers, orderItems, orders, services, stores } from "@/server/db/schema";
import type { Actor } from "@/server/errors";
import {
  acceptOrder,
  cancelOnlineOrder,
  countOrdersAwaiting,
  createOnlineOrder,
  findOnlineOrder,
  findOrderStore,
  orderMenu,
  ordersAwaiting,
  orderTimes,
  saveOrderSettings,
  setSoldOut,
  type OrderSettingsInput,
} from "@/server/online-orders";
import { completeOrder, createOrder, setOrderStatus } from "@/server/orders";
import { createStoreForUser } from "@/server/stores";
import { createUser, testDb } from "./helpers";

describe("pedidos pelo link", () => {
  let db: Db;
  let owner: Actor;
  let frango: string;
  let farofa: string;
  let settings: OrderSettingsInput;
  let today: string;
  let monday: string;
  let now: Date;
  const store = async () => (await findOrderStore(db, "brasa"))!;
  const day = (n: number) => addDays(monday, n);
  const order = async (over: Partial<Parameters<typeof createOnlineOrder>[2]> = {}) =>
    createOnlineOrder(
      db,
      await store(),
      {
        items: [{ serviceId: frango, quantity: 2 }],
        expectedTotalCents: 11000,
        fulfillment: "pickup",
        day: monday,
        time: "11:00",
        name: "maria souza",
        phone: "(11) 97777-0001",
        ...over,
      },
      { ip: null, now },
    );

  beforeAll(async () => {
    db = await testDb();
    const u = await createUser(db, "Dona");
    const s = await createStoreForUser(db, u.id, { storeName: "Brasa", segment: "assados" });
    owner = { storeId: s.id, userId: u.id, role: "owner" };
    const list = await db.select().from(services).where(eq(services.storeId, s.id));
    frango = list.find((x) => x.name === "Frango assado")!.id;
    farofa = list.find((x) => x.name === "Farofa")!.id;
    today = localDay();
    monday = addDays(today, 1);
    while (weekdayOf(monday) !== 1) monday = addDays(monday, 1);
    now = localDateTime(addDays(monday, -1), "20:00");
    settings = {
      enabled: true,
      slug: "brasa",
      hours: DEFAULT_HOURS,
      slotMin: 30,
      minNoticeMin: 60,
      maxDays: 15,
      autoConfirm: false,
      contactPhone: "",
      pickup: true,
      delivery: true,
      deliveryFee: "8,00",
      deliveryArea: "Centro",
      minOrder: "20,00",
      maxPerSlot: null,
      products: list.map((p) => ({ id: p.id, online: p.name !== "Marmita", description: p.id === frango ? "Com farofa" : "" })),
    };
    await saveOrderSettings(db, owner, settings);
  });

  it("só o dono configura e cada tipo de loja tem o seu link", async () => {
    await expect(saveOrderSettings(db, { ...owner, role: "staff" }, settings)).rejects.toThrow();
    await expect(saveOrderSettings(db, owner, { ...settings, pickup: false, delivery: false })).rejects.toThrow(/retirada/);
    await expect(saveOrderSettings(db, owner, { ...settings, products: [] })).rejects.toThrow(/produto/);
    await expect(
      saveBookingSettings(db, owner, { ...settings, serviceIds: [frango], professionalDays: {} }),
    ).rejects.toThrow(/Agenda/);
    // O endereço de pedidos não abre a página de agendamento.
    expect(await findBookingStore(db, "brasa")).toBeNull();
    expect(await store()).toBeTruthy();
  });

  it("cardápio mostra só o que a loja escolheu", async () => {
    const menu = await orderMenu(db, owner.storeId);
    expect(menu.map((m) => m.name)).not.toContain("Marmita");
    expect(menu.find((m) => m.id === frango)?.description).toBe("Com farofa");
  });

  it("horários respeitam expediente, antecedência e folga", async () => {
    const at = (t: string) => localDateTime(monday, t);
    const [d] = await orderTimes(db, await store(), { from: monday, to: monday, now: at("17:10") });
    expect(d.times).toEqual(["18:30"]);
    await addClosure(db, owner, { professionalId: null, startDay: day(3), endDay: day(3) });
    const days = await orderTimes(db, await store(), { now });
    expect(days.find((x) => x.day === day(3))?.times).toEqual([]);
    expect(days.find((x) => weekdayOf(x.day) === 0)?.times).toEqual([]);
  });

  it("cria o pedido com cliente novo, itens e taxa, esperando a loja", async () => {
    const { id, token } = await order({
      fulfillment: "delivery",
      address: "Rua A, 10, Centro",
      items: [
        { serviceId: frango, quantity: 1 },
        { serviceId: farofa, quantity: 1 },
        { serviceId: frango, quantity: 1 },
      ],
      expectedTotalCents: 11000 + 1200 + 800,
    });
    const [o] = await db.select().from(orders).where(eq(orders.id, id));
    expect(o).toMatchObject({ source: "online", awaitingApproval: true, status: "received", totalCents: 13000, deliveryFeeCents: 800, createdBy: null });
    expect(o.publicTokenHash).not.toBe(token);
    const items = await db.select().from(orderItems).where(eq(orderItems.orderId, id));
    expect(items.map((i) => i.quantity).sort()).toEqual([1, 2]);
    const [c] = await db.select().from(customers).where(eq(customers.id, o.customerId));
    expect(c.name).toBe("Maria Souza");

    expect(await countOrdersAwaiting(db, owner.storeId, now)).toBe(1);
    const [w] = await ordersAwaiting(db, owner.storeId, now);
    expect(w.items).toBe("2× Frango assado, 1× Farofa");
    await acceptOrder(db, owner, id);
    expect(await countOrdersAwaiting(db, owner.storeId, now)).toBe(0);
    await expect(acceptOrder(db, owner, id)).rejects.toThrow(/respondido/);
    const seen = await findOnlineOrder(db, owner.storeId, token);
    expect(seen?.order.awaitingApproval).toBe(false);
    expect(await findOnlineOrder(db, "outra-loja", token)).toBeNull();

    // Começou a preparar: o cliente não cancela mais sozinho. Entregue: vira venda com a taxa.
    await setOrderStatus(db, owner, id, "preparing");
    await expect(cancelOnlineOrder(db, owner.storeId, token)).rejects.toThrow(/já começou/);
    const sale = await completeOrder(db, owner, id, { paymentMethod: "pix", giveStamp: false });
    expect(sale.totalCents).toBe(13000);
  });

  it("preço e cardápio valem os do servidor", async () => {
    await expect(order({ expectedTotalCents: 100 })).rejects.toThrow(/preços mudaram/);
    const [marmita] = await db
      .select()
      .from(services)
      .where(and(eq(services.storeId, owner.storeId), eq(services.name, "Marmita")));
    await expect(order({ items: [{ serviceId: marmita.id, quantity: 1 }] })).rejects.toThrow(/cardápio/);
    await expect(order({ items: [{ serviceId: farofa, quantity: 1 }], expectedTotalCents: 1200 })).rejects.toThrow(/mínimo/);
    await expect(order({ items: [{ serviceId: frango, quantity: -1 }] })).rejects.toThrow();
    await expect(order({ fulfillment: "delivery", address: "", expectedTotalCents: 11800 })).rejects.toThrow(/endereço/);
    await expect(order({ time: "07:00" })).rejects.toThrow(/disponível/);
    await expect(order({ time: "11:07" })).rejects.toThrow(/disponível/);
    await expect(order({ day: day(40) })).rejects.toThrow(/data/);
  });

  it("acabou hoje: sai dos pedidos do dia, mas vale para amanhã", async () => {
    await setSoldOut(db, owner, frango, true);
    const late = { ip: null, now: localDateTime(today, "00:01") };
    await saveOrderSettings(db, owner, { ...settings, hours: DEFAULT_HOURS.map(() => DEFAULT_HOURS[1]) });
    const base = {
      items: [{ serviceId: frango, quantity: 1 }],
      expectedTotalCents: 5500,
      fulfillment: "pickup" as const,
      time: "12:00",
      name: "Rui",
      phone: "11977770009",
    };
    await expect(createOnlineOrder(db, await store(), { ...base, day: today }, late)).rejects.toThrow(/acabou por hoje/);
    await createOnlineOrder(db, await store(), { ...base, day: addDays(today, 1) }, late);
    await setSoldOut(db, owner, frango, false);
    await createOnlineOrder(db, await store(), { ...base, day: today }, late);
    await saveOrderSettings(db, owner, settings);
  });

  it("limite por horário conta os pedidos da equipe e segura a disputa pela última vaga", async () => {
    await saveOrderSettings(db, owner, { ...settings, maxPerSlot: 2 });
    const c = await createCustomer(db, owner, { name: "Da casa", phone: "11955550000" });
    await createOrder(db, owner, {
      customerId: c.id,
      items: [{ serviceId: frango, quantity: 1 }],
      fulfillment: "pickup",
      day: day(1),
      time: "12:10",
    });
    const tries = await Promise.allSettled([
      order({ day: day(1), time: "12:00", phone: "11966660001" }),
      order({ day: day(1), time: "12:00", phone: "11966660002" }),
    ]);
    expect(tries.map((t) => t.status).sort()).toEqual(["fulfilled", "rejected"]);
    const [d] = await orderTimes(db, await store(), { from: day(1), to: day(1), now });
    expect(d.times).not.toContain("12:00");
    expect(d.times).toContain("12:30");
    await saveOrderSettings(db, owner, settings);
  });

  it("limita pedidos em aberto por telefone e não altera o cadastro existente", async () => {
    const phone = "11944440000";
    const c = await createCustomer(db, owner, { name: "Carlos Lima", phone });
    const first = await order({ phone, name: "Outro Nome", day: day(2) });
    const [o] = await db.select().from(orders).where(eq(orders.id, first.id));
    expect(o.customerId).toBe(c.id);
    expect(o.notes).toContain("Outro Nome");
    await order({ phone, day: day(2) });
    await order({ phone, day: day(2) });
    await expect(order({ phone, day: day(2) })).rejects.toThrow(/em aberto/);
    await cancelOnlineOrder(db, owner.storeId, first.token);
    await order({ phone, day: day(2) });
  });

  it("segura excesso de tentativas e loja suspensa", async () => {
    const s = await store();
    const bad = () =>
      createOnlineOrder(
        db,
        s,
        { items: [{ serviceId: frango, quantity: 1 }], expectedTotalCents: 1, fulfillment: "pickup", day: monday, time: "11:00", name: "Robô", phone: "11933330000" },
        { ip: "1.2.3.4", now },
      );
    for (let i = 0; i < 10; i++) await expect(bad()).rejects.toThrow(/preços/);
    await expect(bad()).rejects.toThrow(/Muitos pedidos/);
    await db.update(stores).set({ status: "suspended" }).where(eq(stores.id, owner.storeId));
    expect(await store()).toBeNull();
  });
});
