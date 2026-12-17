import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { localDateTime } from "@/lib/dates";
import { createCustomer } from "@/server/customers";
import type { Db } from "@/server/db/client";
import {
  appointments,
  auditLog,
  cashMovements,
  cashSessions,
  customers,
  expenses,
  orderItems,
  orders,
  professionals,
  saleItems,
  sales,
  services,
  stores,
} from "@/server/db/schema";
import type { Actor } from "@/server/errors";
import { guessCategory, importBackup, parseBackup, previewImport } from "@/server/import";
import { dashboard } from "@/server/reports";
import { createStoreForUser } from "@/server/stores";
import { createUser, testDb } from "./helpers";

let db: Db;
let owner: Actor;

const T = (day: string, time: string) => localDateTime(day, time).getTime();

/** Backup no formato exportado pelo app antigo (versão 2). */
function backup(over: Record<string, unknown> = {}) {
  return JSON.stringify({
    app: "avance-fidelidade",
    versao: 2,
    exportadoEm: T("2026-12-10", "18:00"),
    dados: {
      cfg: {
        store: "Barbearia do Zé",
        type: "barbearia",
        total: 8,
        reward: "1 corte grátis",
        services: ["Corte", "Barba", "Pigmentação"],
        prices: { Corte: 40, Barba: 25.5, Pigmentação: 60 },
        staff: ["Zé", "Léo"],
        staffInfo: { Zé: { pct: 40, fix: 0 }, Léo: { pct: 35.6, fix: 1200 } },
        logo: "data:image/png;base64,AAAA",
      },
      customers: [
        {
          id: "a1",
          name: "maria da silva",
          phone: "(41) 99999-1111",
          stamps: 3,
          redeemed: 1,
          bday: "1990-05-20",
          added: T("2026-01-05", "10:00"),
          history: [
            { d: T("2026-11-01", "00:10"), s: "Corte", v: 40, by: "Zé", pm: "pix" },
            { d: T("2026-11-20", "15:00"), s: "Barba", v: 25.5, by: "Antigo", pm: "din" },
            { d: T("2026-11-25", "15:00"), s: "Visita", v: 0 },
          ],
        },
        { id: "b2", name: "João", phone: "41 99999-1111", stamps: 20, history: [] },
        { id: "c3", name: "Ana", phone: "123", stamps: 0, history: [{ d: T("2026-11-30", "23:50"), v: 30, pm: "cre", items: [{ n: "Frango", q: 1, p: 30 }] }] },
      ],
      appts: [
        { id: "x", date: "2026-12-20", time: "14:30", cid: "a1", svc: "Corte", by: "Zé", st: "ag", v: 40 },
        { id: "y", date: "2026-11-02", time: "09:00", cid: "zz", svc: "Corte", st: "ok" },
      ],
      orders: [
        { id: "o", date: "2026-12-18", time: "12:00", cid: "c3", mode: "ent", addr: "Rua A, 1", items: [{ n: "Frango", q: 2, p: 30 }, { n: "Farofa", q: 0.5, p: 10 }], st: "ag", total: 65 },
      ],
      bills: [
        { id: "b1", kind: "pagar", desc: "Aluguel da sala", v: 900, due: "2026-11-10", paid: true, paidAt: T("2026-11-09", "10:00"), rec: true },
        { id: "b2", kind: "pagar", desc: "Conta de luz", v: 120.4, due: "2026-12-15", paid: false },
        { id: "b3", kind: "receber", desc: "Fiado", v: 50, due: "2026-12-01" },
      ],
      pays: [{ id: "p", name: "Zé", ym: "2026-11", v: 500, d: T("2026-12-05", "10:00") }],
      ins: [{ id: "i", date: "2026-11-12", name: "Pomada", qty: 3, v: 45, sup: "Distribuidora" }],
      cx: {
        cur: { id: "open", openAt: T("2026-12-10", "08:00"), fundo: 50, moves: [] },
        hist: [
          { id: "h", date: "2026-11-20", openAt: T("2026-11-20", "08:00"), closeAt: T("2026-11-20", "20:00"), fundo: 50, din: 25.5, esp: 65.5, cont: 60, dif: -5.5, sang: 10, supr: 0 },
        ],
      },
      ...over,
    },
  });
}

beforeAll(async () => {
  db = await testDb();
  const u = await createUser(db, "Dono");
  const s = await createStoreForUser(db, u.id, { storeName: "Barbearia Nova", segment: "barbearia" });
  owner = { storeId: s.id, userId: u.id, role: "owner" };
});

describe("leitura do backup", () => {
  it("recusa arquivos que não são backup do app", () => {
    expect(() => parseBackup("não é json")).toThrow(/Não foi possível ler/);
    expect(() => parseBackup(JSON.stringify({ app: "outro", dados: { customers: [] } }))).toThrow(/não é um backup/);
    expect(() => parseBackup(JSON.stringify({ app: "avance-fidelidade", dados: {} }))).toThrow(/não é um backup/);
  });

  it("traduz o backup e avisa o que fica de fora", () => {
    const p = parseBackup(backup(), "2026-12-17");
    expect(p.loyaltyTotal).toBe(8);
    expect(p.customers.map((c) => c.name)).toEqual(["Maria da Silva", "João", "Ana"]);
    // Telefone repetido e inválido saem do campo e vão para as observações.
    expect(p.customers[1].phone).toBeNull();
    expect(p.customers[1].notes).toMatch(/repetido/);
    expect(p.customers[2].notes).toMatch(/Telefone do app antigo: 123/);
    // Carimbos acima do cartão ficam no máximo.
    expect(p.customers[1].stamps).toBe(8);
    // Sem data de cadastro: vale a primeira visita; sem visita, fica para o banco (agora).
    expect(p.customers[2].createdAt?.getTime()).toBe(T("2026-11-30", "23:50"));
    expect(p.customers[1].createdAt).toBeNull();
    // Atendimento sem valor não vira venda; o com itens vira venda com itens.
    expect(p.sales).toHaveLength(3);
    expect(p.sales[1]).toMatchObject({ totalCents: 2550, paymentMethod: "dinheiro", professional: "Antigo" });
    expect(p.sales[2].lines).toEqual([{ description: "Frango", quantity: 1, unitPriceCents: 3000, totalCents: 3000 }]);
    // Quem saiu da equipe entra inativo; comissão arredondada.
    expect(p.professionals).toEqual([
      { name: "Zé", commissionPercent: 40, active: true },
      { name: "Léo", commissionPercent: 36, active: true },
      { name: "Antigo", commissionPercent: 0, active: false },
    ]);
    // Horário sem cliente é ignorado; pedido com quantidade fracionada vira uma linha.
    expect(p.appointments).toHaveLength(1);
    expect(p.orders[0].lines).toEqual([
      { description: "2x Frango, 0,5x Farofa", unitPriceCents: 6500, quantity: 1, totalCents: 6500 },
    ]);
    expect(p.expenses.map((e) => [e.category, e.amountCents, e.paidOn])).toEqual([
      ["aluguel", 90000, "2026-11-09"],
      ["contas", 12040, null],
      ["equipe", 50000, "2026-12-05"],
      ["produtos", 4500, "2026-11-12"],
    ]);
    const notes = p.notes.join("\n");
    expect(notes).toMatch(/1 atendimento sem valor/);
    expect(notes).toMatch(/1 conta a receber/);
    expect(notes).toMatch(/salário fixo de Léo/);
    expect(notes).toMatch(/caixa que estava aberto/);
    expect(notes).toMatch(/1 horário sem cliente/);
    expect(notes).toMatch(/autorização para receber mensagens/);
  });

  it("adivinha a categoria pela descrição", () => {
    expect(guessCategory("Conta de água")).toBe("contas");
    expect(guessCategory("DAS do MEI")).toBe("impostos");
    expect(guessCategory("Vendas do mês")).toBe("outros");
  });
});

describe("importação", () => {
  it("só o dono importa", async () => {
    await expect(previewImport(db, { ...owner, role: "manager" }, backup())).rejects.toThrow(/permissão/);
  });

  it("grava tudo e os números batem com o painel", async () => {
    const preview = await previewImport(db, owner, backup());
    expect(preview.blocker).toBeNull();
    expect(preview.counts).toMatchObject({ customers: 3, sales: 3, salesCents: 9550, expenses: 4, cashSessions: 1 });

    await importBackup(db, owner, backup());
    const id = owner.storeId;

    const [store] = await db.select().from(stores).where(eq(stores.id, id));
    expect(store).toMatchObject({ loyaltyTotal: 8, loyaltyReward: "1 corte grátis" });

    const cs = await db.select().from(customers).where(eq(customers.storeId, id));
    expect(cs).toHaveLength(3);
    const maria = cs.find((c) => c.name === "Maria da Silva")!;
    expect(maria).toMatchObject({ phone: "41999991111", stamps: 3, birthday: "1990-05-20", marketingConsent: false });
    expect(maria.lastVisitAt?.getTime()).toBe(T("2026-11-25", "15:00"));

    const ss = await db.select().from(sales).where(eq(sales.storeId, id));
    expect(ss).toHaveLength(3);
    expect(await db.select().from(saleItems).where(eq(saleItems.storeId, id))).toHaveLength(3);
    // A venda em dinheiro de 20/11 cai no turno de caixa daquele dia.
    const [session] = await db.select().from(cashSessions).where(eq(cashSessions.storeId, id));
    expect(session).toMatchObject({ status: "closed", expectedCents: 6550, countedCents: 6000, differenceCents: -550 });
    expect(ss.find((s) => s.totalCents === 2550)!.cashSessionId).toBe(session.id);
    expect(await db.select().from(cashMovements).where(eq(cashMovements.sessionId, session.id))).toHaveLength(1);

    // Painel de novembro: as três vendas (inclusive a do primeiro e do último minuto do mês).
    const d = await dashboard(db, id, "2026-11", { loyaltyTotal: 8, now: new Date("2026-12-17T12:00:00Z") });
    expect(d.current.revenueCents).toBe(9550);

    const [appt] = await db.select().from(appointments).where(eq(appointments.storeId, id));
    expect(appt.status).toBe("scheduled");
    expect(appt.endsAt.getTime() - appt.startsAt.getTime()).toBeGreaterThan(0);
    const [order] = await db.select().from(orders).where(eq(orders.storeId, id));
    expect(order).toMatchObject({ fulfillment: "delivery", address: "Rua A, 1", totalCents: 6500 });
    expect(await db.select().from(orderItems).where(eq(orderItems.orderId, order.id))).toHaveLength(1);

    expect(await db.select().from(expenses).where(eq(expenses.storeId, id))).toHaveLength(4);
    const pros = await db.select().from(professionals).where(eq(professionals.storeId, id));
    expect(pros.find((p) => p.name === "Antigo")!.active).toBe(false);
    // Serviços que já existiam (padrão da barbearia) não duplicam.
    const svc = await db.select().from(services).where(eq(services.storeId, id));
    expect(svc.filter((s) => s.name === "Corte")).toHaveLength(1);
    expect(svc.some((s) => s.name === "Pigmentação")).toBe(true);

    const logs = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.storeId, id), eq(auditLog.action, "store.import")));
    expect(logs).toHaveLength(1);
  });

  it("não importa de novo numa loja com movimento", async () => {
    expect((await previewImport(db, owner, backup())).blocker).toMatch(/já tem clientes/);
    await expect(importBackup(db, owner, backup())).rejects.toThrow(/já tem clientes/);
  });

  it("loja que já tem cliente é recusada sem gravar nada", async () => {
    const u = await createUser(db, "Outro");
    const s = await createStoreForUser(db, u.id, { storeName: "Outra", segment: "barbearia" });
    const actor: Actor = { storeId: s.id, userId: u.id, role: "owner" };
    await createCustomer(db, actor, { name: "Já existe" });
    await expect(importBackup(db, actor, backup())).rejects.toThrow();
    expect(await db.select().from(sales).where(eq(sales.storeId, s.id))).toHaveLength(0);
  });
});
