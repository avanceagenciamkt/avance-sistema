import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/server/db/client";
import { account, memberships, session, user } from "@/server/db/schema";
import type { Actor } from "@/server/errors";
import {
  acceptInvite,
  changeEmail,
  consumeResetLink,
  createInvite,
  createResetLink,
  listMembers,
  readLink,
  removeMember,
  revokeInvite,
  updateMember,
} from "@/server/members";
import { createStoreForUser } from "@/server/stores";
import { saveProfessional } from "@/server/team";
import { createUser, testDb } from "./helpers";

let db: Db;
let owner: Actor;
let otherStoreId: string;

beforeAll(async () => {
  db = await testDb();
  const u = await createUser(db, "Dono");
  const store = await createStoreForUser(db, u.id, { storeName: "AVANCE", segment: "agencia" });
  owner = { storeId: store.id, userId: u.id, role: "owner" };
  const u2 = await createUser(db, "Outro dono");
  otherStoreId = (await createStoreForUser(db, u2.id, { storeName: "Outra", segment: "barbearia" })).id;
});

async function membershipOf(userId: string, storeId = owner.storeId) {
  const [m] = await db.select().from(memberships).where(and(eq(memberships.userId, userId), eq(memberships.storeId, storeId)));
  return m;
}

describe("equipe e acessos", () => {
  it("só o dono convida; o convite vira acesso com o papel e o profissional escolhidos", async () => {
    await expect(createInvite(db, { ...owner, role: "manager" }, { role: "staff" })).rejects.toThrow();
    const pro = await saveProfessional(db, owner, null, { name: "Léo Editor", active: true, commissionPercent: 0 });
    const { token } = await createInvite(db, owner, { role: "staff", professionalId: pro.id, label: "Léo" });
    expect(await readLink(db, token, "invite")).not.toBeNull();
    expect(await readLink(db, token, "reset")).toBeNull();

    const leo = await createUser(db, "Léo");
    const r = await acceptInvite(db, leo.id, token);
    expect(r.storeName).toBe("AVANCE");
    const m = await membershipOf(leo.id);
    expect(m.role).toBe("staff");
    expect(m.professionalId).toBe(pro.id);
    // Convite vale uma vez só.
    const ana = await createUser(db, "Ana");
    await expect(acceptInvite(db, ana.id, token)).rejects.toThrow();
  });

  it("convite vencido ou cancelado não vale; código errado também não", async () => {
    const old = await createInvite(db, owner, { role: "manager" }, new Date(Date.now() - 8 * 86_400_000));
    expect(await readLink(db, old.token, "invite")).toBeNull();
    const c = await createInvite(db, owner, { role: "manager" });
    await revokeInvite(db, owner, c.id);
    expect(await readLink(db, c.token, "invite")).toBeNull();
    expect(await readLink(db, "nao-existe", "invite")).toBeNull();
    const { invites } = await listMembers(db, owner.storeId);
    expect(invites).toHaveLength(0);
  });

  it("a loja nunca fica sem dono", async () => {
    const m = await membershipOf(owner.userId);
    await expect(updateMember(db, owner, m.id, { role: "manager" })).rejects.toThrow(/dono/);
    await expect(removeMember(db, owner, m.id)).rejects.toThrow(/dono/);
    // Com um sócio, dá para rebaixar.
    const socio = await createUser(db, "Sócio");
    await acceptInvite(db, socio.id, (await createInvite(db, owner, { role: "owner" })).token);
    const ms = await membershipOf(socio.id);
    await updateMember(db, owner, ms.id, { role: "manager" });
    expect((await membershipOf(socio.id)).role).toBe("manager");
    await removeMember(db, owner, ms.id);
    expect(await membershipOf(socio.id)).toBeUndefined();
  });

  it("link de nova senha: troca a senha, encerra sessões e só vale para quem é só desta loja", async () => {
    const bia = await createUser(db, "Bia");
    await acceptInvite(db, bia.id, (await createInvite(db, owner, { role: "staff" })).token);
    await db.insert(account).values({ id: crypto.randomUUID(), accountId: bia.id, providerId: "credential", userId: bia.id, password: "hash-antigo" });
    await db.insert(session).values({
      id: crypto.randomUUID(),
      token: crypto.randomUUID(),
      userId: bia.id,
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    const m = await membershipOf(bia.id);
    const { token } = await createResetLink(db, owner, m.id);
    await consumeResetLink(db, token, "hash-novo");
    const [a] = await db.select().from(account).where(eq(account.userId, bia.id));
    expect(a.password).toBe("hash-novo");
    expect(await db.select().from(session).where(eq(session.userId, bia.id))).toHaveLength(0);
    await expect(consumeResetLink(db, token, "outro")).rejects.toThrow();

    // Se a pessoa também é de outra loja, o dono daqui não pode trocar a senha dela.
    await db.insert(memberships).values({ storeId: otherStoreId, userId: bia.id, role: "staff" });
    await expect(createResetLink(db, owner, m.id)).rejects.toThrow(/outra loja/);
    await expect(createResetLink(db, owner, (await membershipOf(owner.userId)).id)).rejects.toThrow(/Minha conta/);
  });

  it("trocar e-mail: valida e não deixa usar e-mail de outra conta", async () => {
    const [other] = await db.select().from(user).limit(1);
    const me = await createUser(db, "Eu");
    await expect(changeEmail(db, me.id, "invalido")).rejects.toThrow(/válido/);
    await expect(changeEmail(db, me.id, other.email.toUpperCase())).rejects.toThrow(/em uso/);
    expect(await changeEmail(db, me.id, "  Novo@Avance.COM ")).toBe("novo@avance.com");
  });
});
