import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { addMonths, localDateTime, localDay, localMonth, monthRange, sameDayInMonth } from "@/lib/dates";
import { listServices } from "@/server/catalog";
import { createCustomer } from "@/server/customers";
import type { Db } from "@/server/db/client";
import { auditLog, customers, expenses, type Service } from "@/server/db/schema";
import type { Actor } from "@/server/errors";
import {
  commissions,
  createExpense,
  deleteExpense,
  expensesOfMonth,
  launchCommission,
  monthResult,
  payExpense,
  unpayExpense,
} from "@/server/finance";
import { comparisonRange, dashboard, LAPSED_DAYS } from "@/server/reports";
import { insertSale, voidSale } from "@/server/sales";
import { createStoreForUser } from "@/server/stores";
import { saveProfessional } from "@/server/team";
import { createUser, testDb } from "./helpers";

let db: Db;
let owner: Actor;
let manager: Actor;
let other: Actor;
let corte: Service;
let ana: string;
let customerId: string;

const MONTH = "2026-11";

async function sell(actor: Actor, at: Date, cents: number, opts: { professionalId?: string | null; pay?: "pix" | "dinheiro" } = {}) {
  return db.transaction((tx) =>
    insertSale(tx, actor, {
      customerId,
      lines: [{ serviceId: corte.id, description: "Corte", unitPriceCents: cents, quantity: 1 }],
      paymentMethod: opts.pay ?? "pix",
      giveStamp: false,
      occurredAt: at,
      professionalId: opts.professionalId ?? null,
    }),
  );
}

beforeAll(async () => {
  db = await testDb();
  const u = await createUser(db, "Dono");
  const s = await createStoreForUser(db, u.id, { storeName: "Barbearia", segment: "barbearia" });
  owner = { storeId: s.id, userId: u.id, role: "owner" };
  manager = { storeId: s.id, userId: u.id, role: "manager" };
  const o = await createUser(db, "Outro");
  const os = await createStoreForUser(db, o.id, { storeName: "Outra", segment: "barbearia" });
  other = { storeId: os.id, userId: o.id, role: "owner" };
  corte = (await listServices(db, owner.storeId)).find((x) => x.name === "Corte")!;
  ana = (await saveProfessional(db, owner, null, { name: "Ana" })).id;
  customerId = (await createCustomer(db, owner, { name: "Cliente Painel" })).id;

  // Novembro/2026, no horário de Brasília.
  await sell(owner, localDateTime("2026-11-01", "00:10"), 4000, { professionalId: ana }); // primeiro minuto do mês
  await sell(owner, localDateTime("2026-11-15", "10:00"), 3000, { pay: "dinheiro" });
  await sell(owner, localDateTime("2026-11-30", "23:50"), 5000, { professionalId: ana }); // último minuto
  const voided = await sell(owner, localDateTime("2026-11-20", "12:00"), 9900, { professionalId: ana });
  await voidSale(db, owner, voided.saleId, "Lançada errada");
  // Fora do mês: 31/10 23:59 e 01/12 00:00 (em UTC já é outro dia; não podem entrar).
  await sell(owner, localDateTime("2026-10-31", "23:59"), 7000);
  await sell(owner, localDateTime("2026-12-01", "00:00"), 8000);
  // Outra loja.
  await db.transaction((tx) =>
    insertSale(tx, other, {
      customerId: null,
      lines: [{ serviceId: null, description: "X", unitPriceCents: 100000, quantity: 1 }],
      paymentMethod: "pix",
      giveStamp: false,
      occurredAt: localDateTime("2026-11-10", "10:00"),
    }),
  );
});

describe("datas por mês", () => {
  it("soma meses e ajusta o dia ao fim do mês", () => {
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2027-01", -1)).toBe("2026-12");
    expect(sameDayInMonth("2027-01-31", 1)).toBe("2027-02-28");
    expect(sameDayInMonth("2028-01-31", 1)).toBe("2028-02-29");
    expect(sameDayInMonth("2027-01-31", 2)).toBe("2027-03-31");
    expect(monthRange("2026-11")).toMatchObject({ firstDay: "2026-11-01", lastDay: "2026-11-30" });
    expect(localDay(monthRange("2026-11").start)).toBe("2026-11-01");
  });

  it("no mês corrente compara o mesmo trecho do mês anterior", () => {
    const now = localDateTime("2026-12-10", "12:00");
    const r = comparisonRange("2026-12", now);
    expect(r.partial).toBe(true);
    expect(localDay(r.start)).toBe("2026-11-01");
    expect(localDay(r.end)).toBe("2026-11-10");
    expect(comparisonRange("2026-11", now).partial).toBe(false);
    expect(localMonth(now)).toBe("2026-12");
  });
});

describe("painel", () => {
  it("soma só as vendas concluídas do mês, no fuso da loja", async () => {
    const d = await dashboard(db, owner.storeId, MONTH, { loyaltyTotal: 10, now: localDateTime("2026-12-17", "12:00") });
    expect(d.current).toMatchObject({ revenueCents: 12000, count: 3, ticketCents: 4000, customers: 1 });
    expect(d.byDay[0]).toMatchObject({ day: "2026-11-01", revenueCents: 4000 });
    expect(d.byDay[29]).toMatchObject({ day: "2026-11-30", revenueCents: 5000 });
    expect(d.byDay[19].revenueCents).toBe(0); // estornada
    expect(d.byPayment).toEqual([
      { method: "pix", revenueCents: 9000 },
      { method: "dinheiro", revenueCents: 3000 },
    ]);
    expect(d.byProfessional).toEqual([{ id: ana, name: "Ana", revenueCents: 9000, count: 2 }]);
    expect(d.topItems[0]).toMatchObject({ description: "Corte", quantity: 3, totalCents: 12000 });
    expect(d.previous).toMatchObject({ revenueCents: 7000, partial: false });
  });

  it("aponta quem sumiu, aniversariantes e cartões completos", async () => {
    const now = new Date();
    const sumido = await createCustomer(db, owner, { name: "Sumido", birthday: `1990-${localMonth().slice(5)}-05` });
    await db
      .update(customers)
      .set({ lastVisitAt: new Date(now.getTime() - (LAPSED_DAYS + 5) * 86_400_000), stamps: 10 })
      .where(eq(customers.id, sumido.id));
    const d = await dashboard(db, owner.storeId, localMonth(), { loyaltyTotal: 10 });
    expect(d.customers.lapsed.map((c) => c.name)).toContain("Sumido");
    expect(d.customers.lapsed.map((c) => c.name)).not.toContain("Cliente Painel"); // veio há pouco
    expect(d.customers.birthdays.map((c) => c.name)).toEqual(["Sumido"]);
    expect(d.customers.cardsComplete.map((c) => c.name)).toEqual(["Sumido"]);
    expect(d.customers.newCount).toBeGreaterThanOrEqual(2);
  });

  it("não mistura lojas", async () => {
    const d = await dashboard(db, other.storeId, MONTH, { loyaltyTotal: 10 });
    expect(d.current.revenueCents).toBe(100000);
    expect(d.byProfessional).toEqual([]);
  });
});

describe("finanças", () => {
  it("só o dono lança despesas", async () => {
    await expect(
      createExpense(db, manager, { description: "Aluguel", category: "aluguel", amount: "1.500,00", dueDate: "2026-11-05" }),
    ).rejects.toThrow(/permissão/);
  });

  it("repete por vários meses com o vencimento ajustado; 'já paga' vale só para a primeira", async () => {
    const rows = await createExpense(db, owner, {
      description: "Internet",
      category: "contas",
      amount: "99,90",
      dueDate: "2027-01-31",
      paid: true,
      repeatMonths: 3,
    });
    expect(rows.map((r) => r.dueDate)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31"]);
    expect(rows.map((r) => !!r.paidOn)).toEqual([true, false, false]);
    expect(rows.every((r) => r.amountCents === 9990)).toBe(true);
  });

  it("recusa valor inválido, categoria de comissão e repetição fora de 1 a 12", async () => {
    const base = { description: "Xx", category: "outros", amount: "10", dueDate: "2026-11-10" };
    await expect(createExpense(db, owner, { ...base, amount: "abc" })).rejects.toThrow(/valor válido/);
    await expect(createExpense(db, owner, { ...base, description: "Pagamento", category: "comissao" })).rejects.toThrow(
      /categoria/,
    );
    await expect(createExpense(db, owner, { ...base, description: "Xx", repeatMonths: 13 })).rejects.toThrow(/1 a 12/);
  });

  it("paga, desfaz com registro e exclui", async () => {
    const [e] = await createExpense(db, owner, { description: "Luz", category: "contas", amount: "180", dueDate: "2026-11-10" });
    const future = addMonths(localMonth(), 1) + "-01";
    await expect(payExpense(db, owner, e.id, future)).rejects.toThrow(/futuro/);
    await payExpense(db, owner, e.id, "2026-11-09");
    await expect(payExpense(db, owner, e.id)).rejects.toThrow(/já está paga/);
    await unpayExpense(db, owner, e.id);
    const logs = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entityId, e.id), eq(auditLog.action, "expense.unpay")));
    expect(logs).toHaveLength(1);
    await expect(payExpense(db, other, e.id)).rejects.toThrow(/não encontrada/);
    await deleteExpense(db, owner, e.id);
    expect((await expensesOfMonth(db, owner.storeId, MONTH)).find((x) => x.id === e.id)).toBeUndefined();
  });

  it("resultado = faturamento − despesas do mês; separa pago, a pagar e vencido", async () => {
    await createExpense(db, owner, {
      description: "Aluguel",
      category: "aluguel",
      amount: "2.000,00",
      dueDate: "2026-11-05",
      paid: true,
    });
    await createExpense(db, owner, { description: "Produtos", category: "produtos", amount: "500", dueDate: "2026-11-20" });
    const r = await monthResult(db, owner.storeId, MONTH, "2026-12-17");
    expect(r).toMatchObject({
      revenueCents: 12000,
      expensesCents: 250000,
      paidCents: 200000,
      openCents: 50000,
      overdueCents: 50000,
      overdueCount: 1,
      resultCents: 12000 - 250000,
    });
    expect(r.byCategory[0]).toEqual({ category: "aluguel", amountCents: 200000 });
  });

  it("comissão: percentual sobre as vendas do profissional, lançada uma vez só", async () => {
    await expect(launchCommission(db, owner, ana, MONTH)).rejects.toThrow(/Não há comissão/);
    await saveProfessional(db, owner, ana, { name: "Ana", commissionPercent: 40 });
    const [c] = await commissions(db, owner.storeId, MONTH);
    expect(c).toMatchObject({ name: "Ana", percent: 40, salesCents: 9000, salesCount: 2, commissionCents: 3600, expense: null });
    const e = await launchCommission(db, owner, ana, MONTH);
    expect(e).toMatchObject({ category: "comissao", amountCents: 3600, dueDate: "2026-11-30", refMonth: MONTH });
    await expect(launchCommission(db, owner, ana, MONTH)).rejects.toThrow(/já foi lançada/);
    expect((await commissions(db, owner.storeId, MONTH))[0].expense?.id).toBe(e.id);
    await expect(launchCommission(db, other, ana, MONTH)).rejects.toThrow(/não encontrado/);
    const audits = await db.select().from(auditLog).where(eq(auditLog.action, "professional.commission"));
    expect(audits).toHaveLength(1);
    // Excluída, pode lançar de novo (ex.: corrigiu o percentual).
    await deleteExpense(db, owner, e.id);
    await expect(launchCommission(db, owner, ana, MONTH)).resolves.toBeTruthy();
    expect(await db.select().from(expenses).where(eq(expenses.category, "comissao"))).toHaveLength(2);
  });
});
