import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { nextDue, situationOf } from "@/lib/billing";
import { addDays, localDay } from "@/lib/dates";
import type { Db } from "@/server/db/client";
import { auditLog, memberships, storePayments, stores } from "@/server/db/schema";
import {
  asPlatformAdmin,
  getPlatformSettings,
  platformOverview,
  platformStore,
  registerPayment,
  savePlan,
  savePlatformSettings,
  setStoreStatus,
  storeSubscription,
  subscriptionPayments,
  voidPayment,
  type PlatformAdmin,
} from "@/server/platform";
import { createStoreForUser } from "@/server/stores";
import { createUser, testDb } from "./helpers";

const TODAY = "2026-12-18";

describe("mensalidades das lojas", () => {
  let db: Db;
  let admin: PlatformAdmin;
  let boss: { id: string; email: string };
  let client: { id: string; email: string };
  let shop: string;
  let agency: string;

  const monthly = (dueOn: string, price = "79,90") =>
    savePlan(db, admin, shop, { plan: "monthly", price, dueOn, contactPhone: "(11) 97777-0001", note: "" });
  const pay = (expectedDueOn: string, over = {}) =>
    registerPayment(db, admin, shop, { amount: "79,90", months: 1, paidOn: TODAY, method: "pix", expectedDueOn, ...over }, TODAY);
  const status = async () => (await db.select({ s: stores.status }).from(stores).where(eq(stores.id, shop)))[0].s;

  beforeAll(async () => {
    db = await testDb();
    boss = await createUser(db, "Sócio");
    client = await createUser(db, "Cliente Barbeiro");
    process.env.AGENCIA_EMAILS = boss.email;
    shop = (await createStoreForUser(db, client.id, { storeName: "Barbearia", segment: "barbearia" })).id;
    agency = (await createStoreForUser(db, boss.id, { storeName: "AVANCE", segment: "agencia" })).id;
    admin = (await asPlatformAdmin(db, boss))!;
  });

  it("administrador precisa ser sócio da loja da AVANCE e estar na lista do servidor", async () => {
    expect(admin.storeId).toBe(agency);
    expect(await asPlatformAdmin(db, client)).toBeNull();

    // Na lista, mas sem ser sócio, mesmo criando outra agência.
    const listed = await createUser(db, "Só na lista");
    process.env.AGENCIA_EMAILS = `${boss.email}, ${listed.email}`;
    expect(await asPlatformAdmin(db, listed)).toBeNull();
    await createStoreForUser(db, listed.id, { storeName: "Outra agência", segment: "agencia" });
    expect(await asPlatformAdmin(db, listed)).toBeNull();
    // Na lista e na equipe, mas não como sócio.
    await db.insert(memberships).values({ storeId: agency, userId: listed.id, role: "manager" });
    expect(await asPlatformAdmin(db, listed)).toBeNull();

    // Sócio fora da lista.
    process.env.AGENCIA_EMAILS = "";
    expect(await asPlatformAdmin(db, boss)).toBeNull();
    process.env.AGENCIA_EMAILS = boss.email;
  });

  it("situação e vencimento", () => {
    const m = (dueOn: string) => situationOf("active", { plan: "monthly", dueOn }, TODAY);
    expect([m("2026-12-17"), m("2026-12-18"), m("2026-12-23"), m("2026-12-24")]).toEqual(["late", "soon", "soon", "ok"]);
    expect(situationOf("active", { plan: "trial", dueOn: TODAY }, TODAY)).toBe("trial");
    expect(situationOf("active", { plan: "trial", dueOn: "2026-12-17" }, TODAY)).toBe("trialOver");
    expect(situationOf("active", null, TODAY)).toBe("none");
    expect(situationOf("suspended", { plan: "courtesy", dueOn: null }, TODAY)).toBe("suspended");
    expect(nextDue("2027-01-31", 31, 1)).toBe("2027-02-28");
    expect(nextDue("2027-02-28", 31, 1)).toBe("2027-03-31");
    expect(nextDue("2026-12-10", 10, 12)).toBe("2027-12-10");
  });

  it("pagamento anda o vencimento uma vez só e mantém o dia combinado", async () => {
    await expect(pay("2027-01-31")).rejects.toThrow(/Defina a mensalidade/);
    await monthly("2027-01-31");
    expect((await pay("2027-01-31")).dueAfter).toBe("2027-02-28");
    await expect(pay("2027-01-31")).rejects.toThrow(/já mudou/);
    // Mudar só o preço não troca o dia 31 pelo 28.
    await monthly("2027-02-28", "99,90");
    expect((await pay("2027-02-28", { amount: "99,90" })).dueAfter).toBe("2027-03-31");
    await expect(pay("2027-03-31", { paidOn: "2026-12-19" })).rejects.toThrow(/futuro/);
    await expect(pay("2027-03-31", { amount: "0" })).rejects.toThrow(/inválido/);
    await expect(pay("2027-03-31", { months: 13 })).rejects.toThrow(/12/);
    expect((await platformOverview(db, admin, TODAY)).receivedCents).toBe(7990 + 9990);
  });

  it("dois registros ao mesmo tempo: só um vale", async () => {
    const r = await Promise.allSettled([pay("2027-03-31"), pay("2027-03-31")]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect((await storeSubscription(db, shop))?.dueOn).toBe("2027-04-30");
  });

  it("desfaz só o último, devolve o vencimento e guarda o registro", async () => {
    const list = await subscriptionPayments(db, shop);
    await expect(voidPayment(db, admin, shop, list[1].id)).rejects.toThrow(/último/);
    await voidPayment(db, admin, shop, list[0].id);
    expect((await storeSubscription(db, shop))?.dueOn).toBe("2027-03-31");
    expect(await subscriptionPayments(db, shop)).toHaveLength(2);
    expect(await db.select().from(storePayments)).toHaveLength(3);
  });

  it("suspende, e o pagamento só reativa quando a loja fica em dia", async () => {
    await monthly("2026-10-10");
    await setStoreStatus(db, admin, shop, "suspended");
    expect((await platformOverview(db, admin, TODAY)).monthlyCents).toBe(0);
    expect(await pay("2026-10-10")).toMatchObject({ reactivated: false, stillSuspended: true });
    expect(await status()).toBe("suspended");
    expect(await pay("2026-11-10", { months: 2 })).toMatchObject({ dueAfter: "2027-01-10", reactivated: true });
    expect(await status()).toBe("active");
    expect((await platformOverview(db, admin, TODAY)).monthlyCents).toBe(7990);
  });

  it("a loja da AVANCE não aparece nem pode ser suspensa", async () => {
    expect((await platformOverview(db, admin)).stores.map((s) => s.name).sort()).toEqual(["Barbearia", "Outra agência"]);
    expect(await platformStore(db, admin, agency)).toBeNull();
    await expect(setStoreStatus(db, admin, agency, "suspended")).rejects.toThrow(/não encontrada/);
    await expect(setStoreStatus(db, admin, "nao-existe", "suspended")).rejects.toThrow(/não encontrada/);
  });

  it("teste, cortesia, dados de recebimento e auditoria", async () => {
    await savePlan(db, admin, shop, { plan: "trial", price: "", dueOn: addDays(localDay(), 14), contactPhone: "", note: "" });
    expect((await platformStore(db, admin, shop))?.situation).toBe("trial");
    await savePlan(db, admin, shop, { plan: "courtesy", price: "", dueOn: "", contactPhone: "", note: "parceiro" });
    expect((await platformStore(db, admin, shop))?.situation).toBe("courtesy");
    await expect(monthly("")).rejects.toThrow(/vencimento/);
    await expect(savePlatformSettings(db, admin, { pixKey: "", pixName: "", whatsapp: "123" })).rejects.toThrow(/WhatsApp/);
    await savePlatformSettings(db, admin, { pixKey: "pix@teste.local", pixName: "AVANCE", whatsapp: "(11) 97777-0002" });
    expect(await getPlatformSettings(db)).toEqual({ pixKey: "pix@teste.local", pixName: "AVANCE", whatsapp: "11977770002" });
    // O dono da loja não recebe a anotação interna.
    expect(Object.keys((await storeSubscription(db, shop))!).sort()).toEqual(["dueOn", "plan", "priceCents"]);
    const actions = (await db.select({ a: auditLog.action }).from(auditLog).where(eq(auditLog.storeId, shop))).map((x) => x.a);
    for (const a of ["subscription.plan", "subscription.payment", "subscription.void", "store.suspend"]) expect(actions).toContain(a);
  });
});
