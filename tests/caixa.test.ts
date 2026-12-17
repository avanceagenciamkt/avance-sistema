import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { addMovement, closeCash, computeTotals, getOpenSession, openCash } from "@/server/cash";
import { listServices } from "@/server/catalog";
import type { Db } from "@/server/db/client";
import { auditLog, sales } from "@/server/db/schema";
import type { Actor } from "@/server/errors";
import { registerSale, voidSale } from "@/server/sales";
import { createStoreForUser } from "@/server/stores";
import { createUser, testDb } from "./helpers";

let db: Db;
let owner: Actor;
let staff: Actor;
let other: Actor;

beforeAll(async () => {
  db = await testDb();
  const u = await createUser(db, "Dono");
  const store = await createStoreForUser(db, u.id, { storeName: "Assados", segment: "assados" });
  owner = { storeId: store.id, userId: u.id, role: "owner" };
  const s = await createUser(db, "Atendente");
  staff = { storeId: store.id, userId: s.id, role: "staff" };
  const o = await createUser(db, "Outro");
  const os = await createStoreForUser(db, o.id, { storeName: "Outra", segment: "barbearia" });
  other = { storeId: os.id, userId: o.id, role: "owner" };
});

async function sell(actor: Actor, paymentMethod: "dinheiro" | "pix", priceIndex = 0) {
  const svc = (await listServices(db, actor.storeId))[priceIndex];
  const r = await registerSale(db, actor, {
    customerId: null,
    items: [{ serviceId: svc.id, quantity: 1 }],
    paymentMethod,
    giveStamp: false,
  });
  return { ...r, price: svc.priceCents };
}

async function totals(actor: Actor) {
  const s = await getOpenSession(db, actor.storeId);
  return computeTotals(db, s!);
}

describe("caixa", () => {
  it("venda com caixa fechado fica sem turno", async () => {
    const r = await sell(owner, "dinheiro");
    const [s] = await db.select().from(sales).where(eq(sales.id, r.saleId));
    expect(s.cashSessionId).toBeNull();
  });

  it("sem caixa aberto não há sangria nem fechamento", async () => {
    await expect(addMovement(db, staff, { type: "sangria", amount: "10", reason: "Teste" })).rejects.toThrow(
      /fechado/,
    );
    await expect(closeCash(db, staff, { counted: "0" })).rejects.toThrow(/já está fechado/);
  });

  it("abre uma vez só por loja", async () => {
    const s = await openCash(db, staff, { opening: "100,00" });
    expect(s.openingCents).toBe(10000);
    await expect(openCash(db, owner, { opening: "50" })).rejects.toThrow(/já está aberto/);
    // outra loja abre o próprio caixa normalmente
    await expect(openCash(db, other, { opening: "0" })).resolves.toBeTruthy();
  });

  it("esperado = troco + vendas em dinheiro + suprimentos − sangrias; pix e estornos não entram", async () => {
    const cash1 = await sell(staff, "dinheiro", 0);
    const cash2 = await sell(staff, "dinheiro", 1);
    const pix = await sell(staff, "pix", 0);
    await addMovement(db, staff, { type: "suprimento", amount: "20", reason: "Troco extra" });
    await addMovement(db, owner, { type: "sangria", amount: "50,00", reason: "Depósito no banco" });
    await voidSale(db, owner, cash2.saleId, "Cliente desistiu");

    const t = await totals(owner);
    expect(t.cashSales).toBe(cash1.price);
    expect(t.byPayment.pix).toBe(pix.price);
    expect(t.suprimentos).toBe(2000);
    expect(t.sangrias).toBe(5000);
    expect(t.expectedCents).toBe(10000 + cash1.price + 2000 - 5000);
    expect(t.salesCount).toBe(2);
  });

  it("não deixa sangria maior que o dinheiro da gaveta nem valores inválidos", async () => {
    const t = await totals(owner);
    await expect(
      addMovement(db, staff, { type: "sangria", amount: String((t.expectedCents + 1) / 100), reason: "Retirada" }),
    ).rejects.toThrow(/maior que o dinheiro/);
    await expect(addMovement(db, staff, { type: "sangria", amount: "0", reason: "Nada" })).rejects.toThrow(
      /maior que zero/,
    );
    await expect(addMovement(db, staff, { type: "suprimento", amount: "abc", reason: "Erro" })).rejects.toThrow(
      /Informe/,
    );
    await expect(addMovement(db, staff, { type: "suprimento", amount: "10", reason: "" })).rejects.toThrow(
      /motivo/,
    );
  });

  it("fecha com o contado, grava esperado e diferença, e registra na auditoria", async () => {
    const before = await totals(owner);
    const counted = before.expectedCents - 300; // faltaram R$ 3,00
    const { session } = await closeCash(db, staff, {
      counted: (counted / 100).toFixed(2).replace(".", ","),
      notes: "Faltou troco",
    });
    expect(session.status).toBe("closed");
    expect(session.expectedCents).toBe(before.expectedCents);
    expect(session.differenceCents).toBe(-300);
    expect(await getOpenSession(db, owner.storeId)).toBeNull();

    const logs = await db.select().from(auditLog).where(eq(auditLog.entityId, session.id));
    expect(logs.map((l) => l.action).sort()).toEqual(
      ["cash.close", "cash.open", "cash.sangria", "cash.suprimento"].sort(),
    );
  });

  it("depois de fechado, abre um novo turno e as vendas vão para ele", async () => {
    const s2 = await openCash(db, owner, { opening: "80" });
    const r = await sell(owner, "dinheiro");
    const [row] = await db.select().from(sales).where(eq(sales.id, r.saleId));
    expect(row.cashSessionId).toBe(s2.id);
  });
});
