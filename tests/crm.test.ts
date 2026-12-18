import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { localDay } from "@/lib/dates";
import { addLeadEvent, convertLead, createLead, crmMetrics, followUps, getLead, leadScore, moveLead } from "@/server/crm";
import type { Db } from "@/server/db/client";
import { customers } from "@/server/db/schema";
import type { Actor } from "@/server/errors";
import { createStoreForUser } from "@/server/stores";
import { createUser, testDb } from "./helpers";

let db: Db;
let actor: Actor;

beforeAll(async () => {
  db = await testDb();
  const u = await createUser(db, "Comercial");
  const store = await createStoreForUser(db, u.id, { storeName: "AVANCE", segment: "agencia" });
  actor = { storeId: store.id, userId: u.id, role: "staff" };
});

describe("CRM", () => {
  it("cadastra, registra contato (vai para Em contato), qualifica e fecha virando cliente", async () => {
    const lead = await createLead(db, actor, {
      name: "Marina Souza",
      company: "Clínica Sorriso",
      phone: "(41) 99876-5432",
      source: "instagram",
      value: "2.500,00",
      hasBudget: true,
      hasNeed: true,
      hasTiming: true,
      nextAction: "Ligar para apresentar a agência",
      nextActionDate: localDay(),
    });
    expect(lead).toMatchObject({ stage: "novo", valueCents: 250000 });
    expect(leadScore(lead)).toBe(3);
    expect((await followUps(db, actor.storeId)).map((l) => l.id)).toEqual([lead.id]);

    await addLeadEvent(db, actor, lead.id, { type: "ligacao", text: "Conversamos, quer proposta de reels." });
    expect((await getLead(db, actor.storeId, lead.id))!.lead.stage).toBe("contato");

    await moveLead(db, actor, lead.id, "proposta");
    const { customerId } = await convertLead(db, actor, lead.id);
    const [c] = await db.select().from(customers).where(eq(customers.id, customerId));
    expect(c).toMatchObject({ name: "Clínica Sorriso", phone: "41998765432" });

    const detail = (await getLead(db, actor.storeId, lead.id))!;
    expect(detail.lead).toMatchObject({ stage: "ganho", customerId });
    expect(detail.events.filter((e) => e.type === "etapa").map((e) => e.toStage)).toEqual(["ganho", "proposta", "contato", "novo"]);
  });

  it("perdido exige motivo e entra na taxa de fechamento", async () => {
    const lead = await createLead(db, actor, { name: "João Lima", source: "indicacao" });
    await expect(moveLead(db, actor, lead.id, "perdido")).rejects.toThrow("motivo");
    await moveLead(db, actor, lead.id, "perdido", "Achou caro");
    const m = await crmMetrics(db, actor.storeId);
    expect(m.winRate).toBe(0.5);
    expect(m.wonCount).toBe(1);
    expect(m.openCount).toBe(0);
  });

  it("valida telefone e e-mail", async () => {
    await expect(createLead(db, actor, { name: "X Y", source: "site", phone: "123" })).rejects.toThrow("Telefone");
    await expect(createLead(db, actor, { name: "X Y", source: "site", email: "sem-arroba" })).rejects.toThrow("E-mail");
  });
});
