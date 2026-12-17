import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { auditLog, memberships, stores } from "@/server/db/schema";
import type { Db } from "@/server/db/client";
import { createStoreForUser, newStoreSchema } from "@/server/stores";
import { createUser, testDb } from "./helpers";

let db: Db;
beforeAll(async () => {
  db = await testDb();
});

describe("criação de loja", () => {
  it("cria a loja, torna o usuário dono e registra auditoria", async () => {
    const u = await createUser(db, "Ana");
    const store = await createStoreForUser(db, u.id, { storeName: "Barbearia do Zé", segment: "barbearia" });

    const [m] = await db.select().from(memberships).where(eq(memberships.storeId, store.id));
    expect(m).toMatchObject({ userId: u.id, role: "owner" });

    const logs = await db.select().from(auditLog).where(eq(auditLog.storeId, store.id));
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ action: "store.create", userId: u.id });
  });

  it("não deixa a loja pela metade se o vínculo falhar", async () => {
    const before = await db.select().from(stores);
    await expect(
      createStoreForUser(db, "usuario-que-nao-existe", { storeName: "Loja Fantasma", segment: "salao" }),
    ).rejects.toThrow();
    const after = await db.select().from(stores);
    expect(after).toHaveLength(before.length);
  });

  it("uma pessoa só vê os vínculos das próprias lojas", async () => {
    const a = await createUser(db, "Bruno");
    const b = await createUser(db, "Carla");
    const sa = await createStoreForUser(db, a.id, { storeName: "Loja A", segment: "assados" });
    await createStoreForUser(db, b.id, { storeName: "Loja B", segment: "assados" });

    const mineA = await db.select().from(memberships).where(eq(memberships.userId, a.id));
    expect(mineA.map((m) => m.storeId)).toEqual([sa.id]);
  });
});

describe("validação de nova loja", () => {
  it("recusa nome curto e segmento desconhecido", () => {
    const r = newStoreSchema.safeParse({ storeName: "x", segment: "padaria" });
    expect(r.success).toBe(false);
  });

  it("limpa espaços do nome", () => {
    const r = newStoreSchema.parse({ storeName: "  Salão Bela  ", segment: "salao" });
    expect(r.storeName).toBe("Salão Bela");
  });
});
