import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { addDays, localDay } from "@/lib/dates";
import {
  addProjectItems,
  addStep,
  cancelDeliverable,
  createProject,
  deadlineMetrics,
  getProject,
  launchPayout,
  listProjects,
  openSteps,
  pendingPayouts,
  punctuality,
  receiveProjectPayment,
  removeStep,
  saveServiceSteps,
  scheduleSteps,
  setStepStatus,
  spreadDueDates,
} from "@/server/agency";
import { listServices } from "@/server/catalog";
import { createCustomer } from "@/server/customers";
import type { Db } from "@/server/db/client";
import { deliverableSteps, expenses, sales, serviceSteps, stores } from "@/server/db/schema";
import type { Actor } from "@/server/errors";
import { deleteExpense } from "@/server/finance";
import { canCreateSegment, createStoreForUser } from "@/server/stores";
import { saveProfessional } from "@/server/team";
import { createUser, testDb } from "./helpers";

let db: Db;
let owner: Actor;
let customerId: string;
let editorId: string;
let reelId: string;
const today = localDay();

beforeAll(async () => {
  db = await testDb();
  const u = await createUser(db, "Agência");
  const store = await createStoreForUser(db, u.id, { storeName: "AVANCE", segment: "agencia" });
  owner = { storeId: store.id, userId: u.id, role: "owner" };
  customerId = (await createCustomer(db, owner, { name: "Padaria Pão Bom" })).id;
  editorId = (await saveProfessional(db, owner, null, { name: "Léo Editor", active: true, commissionPercent: 0 })).id;
  const svc = await listServices(db, store.id);
  reelId = svc.find((s) => s.name === "Reel")!.id;
});

describe("agência", () => {
  it("nasce com serviços, processos padrão e sem cartão fidelidade", async () => {
    const [s] = await db.select().from(stores).where(eq(stores.id, owner.storeId));
    expect(s.loyaltyEnabled).toBe(false);
    const steps = await db.select().from(serviceSteps).where(eq(serviceSteps.serviceId, reelId));
    expect(steps.map((x) => x.name).sort()).toEqual(
      ["Aprovação do cliente", "Edição", "Gravação", "Publicação", "Roteiro"].sort(),
    );
  });

  it("só e-mails liberados criam agência; os demais tipos são livres", () => {
    process.env.AGENCIA_EMAILS = "Dono@Avance.com, outro@x.com";
    expect(canCreateSegment("dono@avance.com", "agencia")).toBe(true);
    expect(canCreateSegment("qualquer@x.com", "agencia")).toBe(false);
    expect(canCreateSegment("qualquer@x.com", "barbearia")).toBe(true);
    delete process.env.AGENCIA_EMAILS;
    expect(canCreateSegment("dono@avance.com", "agencia")).toBe(false);
  });

  it("prazos: etapas de trás para frente, entregas distribuídas e situação do prazo", () => {
    expect(scheduleSteps([1, 1, 2, 2, 1], "2026-12-01", "2026-12-20")).toEqual([
      "2026-12-14",
      "2026-12-15",
      "2026-12-17",
      "2026-12-19",
      "2026-12-20",
    ]);
    // Nunca antes do início.
    expect(scheduleSteps([3, 3], "2026-12-19", "2026-12-20")).toEqual(["2026-12-19", "2026-12-20"]);
    expect(spreadDueDates(4, "2026-12-01", "2026-12-29")).toEqual(["2026-12-08", "2026-12-15", "2026-12-22", "2026-12-29"]);
    expect(punctuality("2026-12-10", null, "2026-12-11")).toBe("late");
    expect(punctuality("2026-12-12", null, "2026-12-11")).toBe("due_soon");
    expect(punctuality("2026-12-30", null, "2026-12-11")).toBe("on_track");
    expect(punctuality("2026-12-10", new Date("2026-12-10T20:00:00-03:00"))).toBe("done_on_time");
    expect(punctuality("2026-12-10", new Date("2026-12-11T09:00:00-03:00"))).toBe("done_late");
  });

  it("projeto com 4 reels e um adicional: entregas, etapas, valor e profissional padrão", async () => {
    await saveServiceSteps(db, owner, reelId, [
      { name: "Roteiro", days: 1 },
      { name: "Gravação", days: 1 },
      { name: "Edição", days: 2, professionalId: editorId, pay: "80,00" },
      { name: "Aprovação do cliente", days: 2 },
      { name: "Publicação", days: 1 },
    ]);
    const p = await createProject(db, owner, {
      customerId,
      title: "Dezembro - Pão Bom",
      startDate: today,
      dueDate: addDays(today, 28),
      items: [
        { kind: "service", serviceId: reelId, quantity: 4, price: "200,00" },
        { kind: "extra", title: "Tráfego pago (adicional)", price: "300,00" },
      ],
    });
    const full = (await getProject(db, owner.storeId, p.id))!;
    expect(full.project.priceCents).toBe(4 * 20000 + 30000);
    expect(full.deliverables.map((d) => d.title)).toEqual([
      "Reel 1 de 4",
      "Reel 2 de 4",
      "Reel 3 de 4",
      "Reel 4 de 4",
      "Tráfego pago (adicional)",
    ]);
    expect(full.deliverables[0].dueDate).toBe(addDays(today, 7));
    const steps = full.deliverables[0].steps;
    expect(steps).toHaveLength(5);
    expect(steps[4].dueDate).toBe(full.deliverables[0].dueDate);
    expect(steps[2]).toMatchObject({ name: "Edição", professionalId: editorId, payCents: 8000 });
  });

  it("insere etapa no meio, conclui a entrega, gera repasse e o desfaz ao excluir a despesa", async () => {
    const [proj] = await listProjects(db, owner.storeId);
    let full = (await getProject(db, owner.storeId, proj.project.id))!;
    const reel = full.deliverables[0];
    const gravacao = reel.steps.find((s) => s.name === "Gravação")!;
    await addStep(db, owner, reel.id, gravacao.id, {
      name: "Entrega do terceirizado",
      professionalId: editorId,
      pay: "50,00",
      dueDate: reel.steps[2].dueDate,
    });
    full = (await getProject(db, owner.storeId, proj.project.id))!;
    expect(full.deliverables[0].steps.map((s) => s.name)).toEqual([
      "Roteiro",
      "Gravação",
      "Entrega do terceirizado",
      "Edição",
      "Aprovação do cliente",
      "Publicação",
    ]);

    // Fila: só a primeira etapa em aberto de cada entrega está liberada.
    const queue = await openSteps(db, owner.storeId);
    expect(queue.filter((q) => q.step.deliverableId === reel.id && !q.blocked).map((q) => q.step.name)).toEqual(["Roteiro"]);

    for (const s of full.deliverables[0].steps) await setStepStatus(db, owner, s.id, "done");
    full = (await getProject(db, owner.storeId, proj.project.id))!;
    expect(full.deliverables[0].completedAt).not.toBeNull();

    const payouts = await pendingPayouts(db, owner.storeId);
    expect(payouts).toEqual([{ professionalId: editorId, name: "Léo Editor", count: 2, totalCents: 13000 }]);

    const r = await launchPayout(db, owner, editorId);
    expect(r).toMatchObject({ totalCents: 13000, count: 2 });
    const [exp] = await db.select().from(expenses).where(eq(expenses.id, r.expenseId));
    expect(exp).toMatchObject({ category: "equipe", amountCents: 13000 });
    expect(await pendingPayouts(db, owner.storeId)).toEqual([]);

    // Etapa repassada não reabre nem sai.
    const paid = full.deliverables[0].steps.find((s) => s.name === "Edição")!;
    await expect(setStepStatus(db, owner, paid.id, "todo")).rejects.toThrow("repassada");
    await expect(removeStep(db, owner, paid.id)).rejects.toThrow("repassada");

    await deleteExpense(db, owner, r.expenseId);
    const back = await db
      .select()
      .from(deliverableSteps)
      .where(and(eq(deliverableSteps.storeId, owner.storeId), eq(deliverableSteps.id, paid.id)));
    expect(back[0].payoutExpenseId).toBeNull();
    expect((await pendingPayouts(db, owner.storeId))[0].totalCents).toBe(13000);

    const m = await deadlineMetrics(db, owner.storeId, today.slice(0, 7));
    expect(m.deliveredCount).toBe(1);
    expect(m.onTimeRate).toBe(1);
    expect(m.openCount).toBe(4);
  });

  it("adicional depois, retirada de entrega e recebimento do cliente", async () => {
    const [proj] = await listProjects(db, owner.storeId);
    await addProjectItems(db, owner, proj.project.id, {
      items: [{ kind: "extra", title: "Fotos extras", price: "150,00" }],
      dueDate: addDays(today, 10),
    });
    let full = (await getProject(db, owner.storeId, proj.project.id))!;
    expect(full.project.priceCents).toBe(110000 + 15000);
    const extra = full.deliverables.find((d) => d.title === "Fotos extras")!;
    await cancelDeliverable(db, owner, extra.id);
    full = (await getProject(db, owner.storeId, proj.project.id))!;
    expect(full.project.priceCents).toBe(110000);

    await receiveProjectPayment(db, owner, proj.project.id, { amount: "550,00", paymentMethod: "pix" });
    full = (await getProject(db, owner.storeId, proj.project.id))!;
    expect(full.project.receivedCents).toBe(55000);
    const [sale] = await db.select().from(sales).where(eq(sales.storeId, owner.storeId));
    expect(sale).toMatchObject({ customerId, totalCents: 55000, paymentMethod: "pix" });
  });

  it("outra loja não enxerga nem mexe no projeto", async () => {
    const u = await createUser(db, "Intruso");
    const other = await createStoreForUser(db, u.id, { storeName: "Outra", segment: "barbearia" });
    const intruder: Actor = { storeId: other.id, userId: u.id, role: "owner" };
    const [proj] = await listProjects(db, owner.storeId);
    expect(await getProject(db, other.id, proj.project.id)).toBeNull();
    const full = (await getProject(db, owner.storeId, proj.project.id))!;
    await expect(setStepStatus(db, intruder, full.deliverables[1].steps[0].id, "done")).rejects.toThrow("não encontrada");
  });
});
