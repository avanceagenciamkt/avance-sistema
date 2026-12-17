import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { localDay } from "@/lib/dates";
import { listServices, updateLoyaltySettings, updateService } from "@/server/catalog";
import { createCustomer, deleteCustomer, getCustomer, searchCustomers, updateCustomer } from "@/server/customers";
import type { Db } from "@/server/db/client";
import { auditLog, loyaltyEvents, sales } from "@/server/db/schema";
import type { Actor } from "@/server/errors";
import { redeemReward, registerSale, salesOfDay, voidSale } from "@/server/sales";
import { createStoreForUser } from "@/server/stores";
import { createUser, testDb } from "./helpers";

let db: Db;
let owner: Actor;
let staff: Actor;
let other: Actor;

beforeAll(async () => {
  db = await testDb();
  const u = await createUser(db, "Dono");
  const store = await createStoreForUser(db, u.id, { storeName: "Barbearia", segment: "barbearia" });
  owner = { storeId: store.id, userId: u.id, role: "owner" };
  const s = await createUser(db, "Atendente");
  staff = { storeId: store.id, userId: s.id, role: "staff" };
  const o = await createUser(db, "Outro dono");
  const otherStore = await createStoreForUser(db, o.id, { storeName: "Concorrente", segment: "salao" });
  other = { storeId: otherStore.id, userId: o.id, role: "owner" };
  await updateLoyaltySettings(db, owner, { enabled: true, total: 3, reward: "Corte grátis" });
});

async function firstService(actor: Actor) {
  return (await listServices(db, actor.storeId))[0];
}

describe("clientes", () => {
  it("cadastra com nome arrumado e telefone só com dígitos", async () => {
    const c = await createCustomer(db, staff, { name: "  joão  da silva ", phone: "(11) 98765-4321" });
    expect(c.name).toBe("João da Silva");
    expect(c.phone).toBe("11987654321");
    expect(c.searchName).toBe("joao da silva");
  });

  it("não deixa dois clientes com o mesmo telefone na mesma loja", async () => {
    await expect(createCustomer(db, owner, { name: "Outro João", phone: "11 98765 4321" })).rejects.toThrow(
      /mesmo telefone|este telefone/,
    );
  });

  it("o mesmo telefone pode existir em outra loja", async () => {
    await expect(createCustomer(db, other, { name: "João", phone: "11987654321" })).resolves.toBeTruthy();
  });

  it("recusa telefone inválido e aniversário no futuro", async () => {
    await expect(createCustomer(db, owner, { name: "Ana", phone: "1234" })).rejects.toThrow(/Telefone inválido/);
    await expect(createCustomer(db, owner, { name: "Ana", birthday: "2999-01-01" })).rejects.toThrow(/aniversário/);
  });

  it("busca sem acento, por sobrenome e por telefone, só na própria loja", async () => {
    await createCustomer(db, owner, { name: "Márcia Antônia" });
    expect((await searchCustomers(db, owner.storeId, "marcia")).map((c) => c.name)).toContain("Márcia Antônia");
    expect((await searchCustomers(db, owner.storeId, "antonia")).map((c) => c.name)).toContain("Márcia Antônia");
    expect((await searchCustomers(db, owner.storeId, "4321")).map((c) => c.name)).toEqual(["João da Silva"]);
    expect(await searchCustomers(db, other.storeId, "marcia")).toHaveLength(0);
  });

  it("não edita cliente de outra loja", async () => {
    const [c] = await searchCustomers(db, owner.storeId, "marcia");
    await expect(updateCustomer(db, other, c.id, { name: "Invasão" })).rejects.toThrow(/não encontrado/);
  });

  it("atendente não exclui; dono exclui, os dados pessoais somem e as vendas ficam", async () => {
    const c = await createCustomer(db, owner, { name: "Pedro Excluir", phone: "21999998888" });
    const svc = await firstService(owner);
    const sale = await registerSale(db, owner, {
      customerId: c.id,
      items: [{ serviceId: svc.id, quantity: 1 }],
      paymentMethod: "pix",
      giveStamp: true,
    });
    await expect(deleteCustomer(db, staff, c.id)).rejects.toThrow(/permissão/);
    await deleteCustomer(db, owner, c.id);
    expect(await getCustomer(db, owner.storeId, c.id)).toBeNull();
    const [kept] = await db.select().from(sales).where(eq(sales.id, sale.saleId));
    expect(kept.totalCents).toBe(svc.priceCents);
    // o telefone fica livre para um novo cadastro
    await expect(createCustomer(db, owner, { name: "Pedro Novo", phone: "21999998888" })).resolves.toBeTruthy();
  });
});

describe("venda e cartão fidelidade", () => {
  it("usa o preço do cadastro, soma avulsos e dá um carimbo por venda", async () => {
    const c = await createCustomer(db, staff, { name: "Carla Fiel" });
    const svc = await firstService(owner);
    const r = await registerSale(db, staff, {
      customerId: c.id,
      items: [
        { serviceId: svc.id, quantity: 2 },
        { description: "Pomada", unitPriceCents: 2590, quantity: 1 },
      ],
      paymentMethod: "dinheiro",
      giveStamp: true,
    });
    expect(r.totalCents).toBe(svc.priceCents * 2 + 2590);
    expect(r).toMatchObject({ stamped: true, stamps: 1, cardComplete: false });
  });

  it("mudar o preço depois não altera vendas antigas", async () => {
    const svc = await firstService(owner);
    const r = await registerSale(db, owner, {
      customerId: null,
      items: [{ serviceId: svc.id, quantity: 1 }],
      paymentMethod: "pix",
      giveStamp: false,
    });
    await updateService(db, owner, svc.id, { name: svc.name, price: "99,90" });
    const [s] = await db.select().from(sales).where(eq(sales.id, r.saleId));
    expect(s.totalCents).toBe(svc.priceCents);
    await updateService(db, owner, svc.id, { name: svc.name, price: String(svc.priceCents / 100) });
    const logs = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.storeId, owner.storeId), eq(auditLog.action, "service.price")));
    expect(logs).toHaveLength(2);
  });

  it("cartão completo não ganha carimbo extra; só gerente ou dono resgata", async () => {
    const c = await createCustomer(db, owner, { name: "Bia Completa" });
    const svc = await firstService(owner);
    const sell = () =>
      registerSale(db, staff, {
        customerId: c.id,
        items: [{ serviceId: svc.id, quantity: 1 }],
        paymentMethod: "pix",
        giveStamp: true,
      });
    await sell();
    await sell();
    const third = await sell();
    expect(third).toMatchObject({ stamps: 3, cardComplete: true });
    const fourth = await sell();
    expect(fourth).toMatchObject({ stamped: false, stamps: 3 });

    await expect(redeemReward(db, staff, c.id)).rejects.toThrow(/permissão/);
    expect(await redeemReward(db, owner, c.id)).toEqual({ stamps: 0 });
    await expect(redeemReward(db, owner, c.id)).rejects.toThrow(/não está completo/);
    const events = await db.select().from(loyaltyEvents).where(eq(loyaltyEvents.customerId, c.id));
    expect(events.reduce((n, e) => n + e.delta, 0)).toBe(0);
  });

  it("não vende serviço de outra loja nem para cliente de outra loja", async () => {
    const theirSvc = await firstService(other);
    await expect(
      registerSale(db, owner, {
        customerId: null,
        items: [{ serviceId: theirSvc.id, quantity: 1 }],
        paymentMethod: "pix",
        giveStamp: false,
      }),
    ).rejects.toThrow(/não está mais disponível/);
    const theirCustomer = await createCustomer(db, other, { name: "Cliente Deles" });
    const svc = await firstService(owner);
    await expect(
      registerSale(db, owner, {
        customerId: theirCustomer.id,
        items: [{ serviceId: svc.id, quantity: 1 }],
        paymentMethod: "pix",
        giveStamp: true,
      }),
    ).rejects.toThrow(/Cliente não encontrado/);
  });

  it("estorno pede motivo e permissão, tira a venda do total do dia e devolve o carimbo", async () => {
    const c = await createCustomer(db, owner, { name: "Davi Estorno" });
    const svc = await firstService(owner);
    const before = await salesOfDay(db, owner.storeId, localDay());
    const r = await registerSale(db, staff, {
      customerId: c.id,
      items: [{ serviceId: svc.id, quantity: 1 }],
      paymentMethod: "credito",
      giveStamp: true,
    });
    const mid = await salesOfDay(db, owner.storeId, localDay());
    expect(mid.totalCents).toBe(before.totalCents + svc.priceCents);

    await expect(voidSale(db, staff, r.saleId, "erro")).rejects.toThrow(/permissão/);
    await expect(voidSale(db, owner, r.saleId, "")).rejects.toThrow(/motivo/);
    expect(await voidSale(db, owner, r.saleId, "Lançado em dobro")).toEqual({ stampRemoved: true });
    await expect(voidSale(db, owner, r.saleId, "de novo")).rejects.toThrow(/já estornada/);

    const after = await salesOfDay(db, owner.storeId, localDay());
    expect(after.totalCents).toBe(before.totalCents);
    expect((await getCustomer(db, owner.storeId, c.id))?.stamps).toBe(0);
  });

  it("sem cartão ligado, não dá carimbo", async () => {
    await updateLoyaltySettings(db, owner, { enabled: false, total: 3, reward: "Corte grátis" });
    const c = await createCustomer(db, owner, { name: "Eva Sem Cartão" });
    const svc = await firstService(owner);
    const r = await registerSale(db, owner, {
      customerId: c.id,
      items: [{ serviceId: svc.id, quantity: 1 }],
      paymentMethod: "pix",
      giveStamp: true,
    });
    expect(r.stamped).toBe(false);
    await updateLoyaltySettings(db, owner, { enabled: true, total: 3, reward: "Corte grátis" });
  });

  it("atendente não muda serviços nem regra do cartão", async () => {
    const svc = await firstService(owner);
    await expect(updateService(db, staff, svc.id, { name: "X", price: "1" })).rejects.toThrow(/permissão/);
    await expect(updateLoyaltySettings(db, staff, { enabled: true, total: 5, reward: "x y" })).rejects.toThrow(
      /permissão/,
    );
  });
});
