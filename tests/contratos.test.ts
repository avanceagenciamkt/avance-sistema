import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { addDays, localDay } from "@/lib/dates";
import { addProjectItems, getProject, receiveProjectPayment } from "@/server/agency";
import { listServices } from "@/server/catalog";
import {
  billingDue,
  billingOverview,
  chargeStatus,
  createContract,
  cycleEnd,
  cycleStart,
  generateNextCycle,
  getContract,
  setContractStatus,
  syncContracts,
  updateContract,
} from "@/server/contracts";
import { createCustomer } from "@/server/customers";
import type { Db } from "@/server/db/client";
import { contracts, projects } from "@/server/db/schema";
import type { Actor } from "@/server/errors";
import { createStoreForUser } from "@/server/stores";
import { createUser, testDb } from "./helpers";

let db: Db;
let owner: Actor;
let staff: Actor;
let customerId: string;
let reelId: string;
let postId: string;

beforeAll(async () => {
  db = await testDb();
  const u = await createUser(db, "Agência contratos");
  const store = await createStoreForUser(db, u.id, { storeName: "AVANCE", segment: "agencia" });
  owner = { storeId: store.id, userId: u.id, role: "owner" };
  staff = { ...owner, role: "staff" };
  customerId = (await createCustomer(db, owner, { name: "Pizzaria Forno Vivo" })).id;
  const svc = await listServices(db, store.id);
  reelId = svc.find((s) => s.name === "Reel")!.id;
  postId = svc.find((s) => s.name === "Post estático")!.id;
});

const pack = (over: Record<string, unknown> = {}) => ({
  customerId,
  title: "Gestão de redes",
  monthly: "1.500,00",
  billingDay: 10,
  startDate: "2026-11-15",
  items: [
    { kind: "service" as const, serviceId: reelId, quantity: 4 },
    { kind: "service" as const, serviceId: postId, quantity: 8 },
    { kind: "extra" as const, title: "Relatório mensal" },
  ],
  ...over,
});

describe("contratos recorrentes", () => {
  it("ciclos no mesmo dia de cada mês e vencimento no próximo dia X", () => {
    expect(cycleStart("2026-01-31", 1)).toBe("2026-02-28");
    expect(cycleEnd("2026-11-15", 0)).toBe("2026-12-14");
    expect(billingDue("2026-11-15", 10)).toBe("2026-12-10");
    expect(billingDue("2026-11-15", 20)).toBe("2026-11-20");
    expect(chargeStatus(1000, 1000, "2026-01-01", "2026-02-01")).toBe("paid");
    expect(chargeStatus(1000, 400, "2026-01-01", "2026-02-01")).toBe("late");
    expect(chargeStatus(1000, 0, "2026-02-01", "2026-02-01")).toBe("today");
  });

  it("só dono e gerente cadastram contratos", async () => {
    await expect(createContract(db, staff, pack(), "2026-12-18")).rejects.toThrow();
  });

  it("gera os meses já começados com as entregas do pacote, a mensalidade e o vencimento", async () => {
    const c = await createContract(db, owner, pack(), "2026-12-18");
    const data = await getContract(db, owner.storeId, c.id);
    // Ciclos de 15/11 e 15/12 já começaram; 15/01 ainda não (mais de 7 dias à frente).
    expect(data!.cycles.map((x) => x.period).sort()).toEqual(["2026-11", "2026-12"]);
    const dec = data!.cycles.find((x) => x.period === "2026-12")!;
    expect(dec.priceCents).toBe(150_000);
    expect(String(dec.billingDueDate).slice(0, 10)).toBe("2027-01-10");
    const p = await getProject(db, owner.storeId, dec.id);
    expect(p!.deliverables).toHaveLength(13);
    expect(p!.deliverables.find((d) => d.title === "Reel 1 de 4")!.steps.length).toBeGreaterThan(0);
    expect(p!.deliverables.every((d) => d.priceCents === 0)).toBe(true);

    // Rodar de novo não duplica; perto do próximo ciclo, gera mais um.
    expect(await syncContracts(db, owner.storeId, "2026-12-18")).toBe(0);
    expect(await syncContracts(db, owner.storeId, "2027-01-09")).toBe(1);
  });

  it("avulso somado ao mês entra na cobrança; recebimento baixa a mensalidade", async () => {
    const [c] = await db.select().from(contracts).where(eq(contracts.storeId, owner.storeId));
    const [dec] = await db.select().from(projects).where(eq(projects.period, "2026-12"));
    await addProjectItems(db, owner, dec.id, { items: [{ kind: "extra", title: "Vídeo extra", price: "300,00" }], dueDate: dec.dueDate });
    const before = await billingOverview(db, owner.storeId, "2027-01", "2027-01-12");
    const charge = before.charges.find((x) => x.projectId === dec.id)!;
    expect(charge.priceCents).toBe(180_000);
    expect(charge.status).toBe("late");
    expect(before.mrrCents).toBe(150_000);
    expect(before.overdueCents).toBeGreaterThanOrEqual(180_000);

    await receiveProjectPayment(db, owner, dec.id, { amount: "1.800,00", paymentMethod: "pix" });
    const after = await billingOverview(db, owner.storeId, "2027-01", "2027-01-12");
    expect(after.charges.find((x) => x.projectId === dec.id)!.status).toBe("paid");
    expect(c.monthlyCents).toBe(150_000);
  });

  it("mudar o pacote vale para os próximos meses; pausar e retomar não gera os meses parados", async () => {
    const [c] = await db.select().from(contracts).where(eq(contracts.storeId, owner.storeId));
    await updateContract(db, owner, c.id, { ...pack(), monthly: "2.000,00", items: [{ kind: "service", serviceId: reelId, quantity: 2 }] });
    await setContractStatus(db, owner, c.id, "paused", "2027-01-20");
    expect(await syncContracts(db, owner.storeId, "2027-04-01")).toBe(0);
    await setContractStatus(db, owner, c.id, "active", "2027-04-01");
    const data = await getContract(db, owner.storeId, c.id);
    // Pulou fevereiro e março (pausado); gerou o ciclo que contém 01/04 (15/03 a 14/04).
    expect(data!.cycles.map((x) => x.period)).toEqual(["2027-03", "2027-01", "2026-12", "2026-11"]);
    const mar = data!.cycles[0];
    expect(mar.priceCents).toBe(200_000);
    const p = await getProject(db, owner.storeId, mar.id);
    expect(p!.deliverables).toHaveLength(2);
  });

  it("adiantar o próximo mês e respeitar o fim do contrato", async () => {
    const other = (await createCustomer(db, owner, { name: "Ótica Visão" })).id;
    const today = localDay();
    const c = await createContract(db, owner, pack({ customerId: other, startDate: today, endDate: addDays(today, 40) }), today);
    await generateNextCycle(db, owner, c.id);
    await expect(generateNextCycle(db, owner, c.id)).rejects.toThrow(/termina/);
    await setContractStatus(db, owner, c.id, "canceled", today);
    await expect(setContractStatus(db, owner, c.id, "active", today)).rejects.toThrow(/cancelado/);
  });
});
