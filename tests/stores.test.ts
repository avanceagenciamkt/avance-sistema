import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { auditLog, memberships, stores } from "@/server/db/schema";
import type { Db } from "@/server/db/client";
import { createStoreForUser, isValidLogo, newStoreSchema, updateAppearance } from "@/server/stores";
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

describe("aparência da loja", () => {
  // PNG 1x1 transparente.
  const png =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

  it("aceita só imagens de verdade e recusa SVG e conteúdo disfarçado", () => {
    expect(isValidLogo(png)).toBe(true);
    expect(isValidLogo("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=")).toBe(false);
    expect(isValidLogo("data:image/png;base64," + Buffer.from("<script>alert(1)</script>").toString("base64"))).toBe(false);
    expect(isValidLogo("data:image/png;base64,AAAA" + "A".repeat(200_000))).toBe(false);
    expect(isValidLogo("https://exemplo.com/logo.png")).toBe(false);
  });

  it("troca a cor e a logo, mantém a logo quando não enviada e só o dono altera", async () => {
    const u = await createUser(db, "Dora");
    const store = await createStoreForUser(db, u.id, { storeName: "Salão da Dora", segment: "salao" });
    const owner = { storeId: store.id, userId: u.id, role: "owner" as const };

    await updateAppearance(db, owner, { accentColor: "#7C3AED", logo: png });
    let [row] = await db.select().from(stores).where(eq(stores.id, store.id));
    expect(row).toMatchObject({ accentColor: "#7c3aed", logo: png });

    await updateAppearance(db, owner, { accentColor: "#1d4ed8" });
    [row] = await db.select().from(stores).where(eq(stores.id, store.id));
    expect(row).toMatchObject({ accentColor: "#1d4ed8", logo: png });

    await updateAppearance(db, owner, { accentColor: "#1d4ed8", logo: null });
    [row] = await db.select().from(stores).where(eq(stores.id, store.id));
    expect(row.logo).toBeNull();

    await expect(updateAppearance(db, owner, { accentColor: "azul" })).rejects.toThrow("cor válida");
    await expect(
      updateAppearance(db, { ...owner, role: "staff" }, { accentColor: "#000000" }),
    ).rejects.toThrow("permissão");
  });
});