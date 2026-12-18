import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, gt, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "@/server/audit";
import type { Db } from "@/server/db/client";
import { accessLinks, account, memberships, professionals, ROLES, session, stores, user, type Role } from "@/server/db/schema";
import { assertCan, RuleError, type Actor } from "@/server/errors";

type Reader = Pick<Db, "select">;

export const INVITE_DAYS = 7;
export const RESET_HOURS = 24;
const MAX_PENDING_INVITES = 20;

/** Código do link: 32 bytes aleatórios. Só o hash vai para o banco. */
function newToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/* ---------------------------------------------------------------------------
 * Quem tem acesso
 * ------------------------------------------------------------------------- */

export async function listMembers(db: Reader, storeId: string, now: Date = new Date()) {
  const members = await db
    .select({
      id: memberships.id,
      userId: memberships.userId,
      role: memberships.role,
      professionalId: memberships.professionalId,
      name: user.name,
      email: user.email,
      createdAt: memberships.createdAt,
    })
    .from(memberships)
    .innerJoin(user, eq(user.id, memberships.userId))
    .where(eq(memberships.storeId, storeId))
    .orderBy(asc(memberships.createdAt));
  const invites = await db
    .select()
    .from(accessLinks)
    .where(and(eq(accessLinks.storeId, storeId), eq(accessLinks.kind, "invite"), isNull(accessLinks.usedAt), gt(accessLinks.expiresAt, now)))
    .orderBy(asc(accessLinks.createdAt));
  return { members, invites };
}

async function countOwners(tx: Reader, storeId: string) {
  const [r] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(memberships)
    .where(and(eq(memberships.storeId, storeId), eq(memberships.role, "owner")));
  return r.n;
}

async function checkProfessional(tx: Reader, storeId: string, professionalId: string | null | undefined) {
  if (!professionalId) return null;
  const [p] = await tx
    .select({ id: professionals.id })
    .from(professionals)
    .where(and(eq(professionals.id, professionalId), eq(professionals.storeId, storeId)));
  if (!p) throw new RuleError("Profissional não encontrado.");
  return p.id;
}

const memberSchema = z.object({
  role: z.enum(ROLES, { error: "Escolha o papel." }),
  professionalId: z.string().nullable().optional(),
});

async function ownMembership(tx: Reader, actor: Actor, id: string) {
  const [m] = await tx.select().from(memberships).where(and(eq(memberships.id, id), eq(memberships.storeId, actor.storeId)));
  if (!m) throw new RuleError("Acesso não encontrado.");
  return m;
}

export async function updateMember(db: Db, actor: Actor, id: string, input: z.input<typeof memberSchema>) {
  assertCan(actor, "team.manage");
  const r = memberSchema.safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  await db.transaction(async (tx) => {
    const m = await ownMembership(tx, actor, id);
    if (m.role === "owner" && r.data.role !== "owner" && (await countOwners(tx, actor.storeId)) <= 1) {
      throw new RuleError("A loja precisa ter pelo menos um dono. Promova outra pessoa antes.");
    }
    const professionalId = await checkProfessional(tx, actor.storeId, r.data.professionalId);
    await tx.update(memberships).set({ role: r.data.role, professionalId }).where(eq(memberships.id, id));
    await audit(tx, {
      storeId: actor.storeId,
      userId: actor.userId,
      action: "member.update",
      entity: "membership",
      entityId: id,
      data: { from: m.role, to: r.data.role },
    });
  });
}

/** Tira o acesso à loja na hora (toda tela confere o vínculo). A conta da pessoa continua existindo. */
export async function removeMember(db: Db, actor: Actor, id: string) {
  assertCan(actor, "team.manage");
  await db.transaction(async (tx) => {
    const m = await ownMembership(tx, actor, id);
    if (m.role === "owner" && (await countOwners(tx, actor.storeId)) <= 1) {
      throw new RuleError("A loja precisa ter pelo menos um dono.");
    }
    await tx.delete(memberships).where(eq(memberships.id, id));
    await audit(tx, { storeId: actor.storeId, userId: actor.userId, action: "member.remove", entity: "membership", entityId: id, data: { userId: m.userId } });
  });
}

/* ---------------------------------------------------------------------------
 * Convites
 * ------------------------------------------------------------------------- */

const inviteSchema = z.object({
  role: z.enum(ROLES, { error: "Escolha o papel." }),
  professionalId: z.string().nullable().optional(),
  label: z
    .string()
    .optional()
    .transform((v) => v?.trim() || null)
    .refine((v) => v === null || v.length <= 60, "Nome: até 60 caracteres."),
});

export async function createInvite(db: Db, actor: Actor, input: z.input<typeof inviteSchema>, now: Date = new Date()) {
  assertCan(actor, "team.manage");
  const r = inviteSchema.safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  return db.transaction(async (tx) => {
    const [pending] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(accessLinks)
      .where(and(eq(accessLinks.storeId, actor.storeId), eq(accessLinks.kind, "invite"), isNull(accessLinks.usedAt), gt(accessLinks.expiresAt, now)));
    if (pending.n >= MAX_PENDING_INVITES) throw new RuleError("Há convites demais em aberto. Cancele alguns antes de criar outro.");
    const professionalId = await checkProfessional(tx, actor.storeId, r.data.professionalId);
    const { token, hash } = newToken();
    const [row] = await tx
      .insert(accessLinks)
      .values({
        storeId: actor.storeId,
        kind: "invite",
        tokenHash: hash,
        role: r.data.role,
        professionalId,
        label: r.data.label,
        expiresAt: new Date(now.getTime() + INVITE_DAYS * 86_400_000),
        createdBy: actor.userId,
      })
      .returning({ id: accessLinks.id });
    await audit(tx, { storeId: actor.storeId, userId: actor.userId, action: "invite.create", entity: "access_link", entityId: row.id, data: { role: r.data.role } });
    return { id: row.id, token };
  });
}

export async function revokeInvite(db: Db, actor: Actor, id: string) {
  assertCan(actor, "team.manage");
  await db.transaction(async (tx) => {
    const [l] = await tx
      .select()
      .from(accessLinks)
      .where(and(eq(accessLinks.id, id), eq(accessLinks.storeId, actor.storeId), eq(accessLinks.kind, "invite")));
    if (!l) throw new RuleError("Convite não encontrado.");
    await tx.delete(accessLinks).where(eq(accessLinks.id, id));
    await audit(tx, { storeId: actor.storeId, userId: actor.userId, action: "invite.revoke", entity: "access_link", entityId: id });
  });
}

/** Lê um link válido (não usado, não vencido) para mostrar a página do convite ou da nova senha. */
export async function readLink(db: Reader, token: string, kind: "invite" | "reset", now: Date = new Date()) {
  if (!token || token.length > 100) return null;
  const [row] = await db
    .select({ link: accessLinks, storeName: stores.name, storeStatus: stores.status })
    .from(accessLinks)
    .innerJoin(stores, eq(stores.id, accessLinks.storeId))
    .where(and(eq(accessLinks.tokenHash, hashToken(token)), eq(accessLinks.kind, kind)));
  if (!row || row.link.usedAt || row.link.expiresAt <= now || row.storeStatus !== "active") return null;
  return row;
}

/** Quem abriu o convite (já logado ou recém-cadastrado) passa a ter acesso à loja. */
export async function acceptInvite(db: Db, userId: string, token: string, now: Date = new Date()) {
  return db.transaction(async (tx) => {
    const row = await readLink(tx, token, "invite", now);
    if (!row) throw new RuleError("Este convite não vale mais. Peça um novo a quem convidou você.");
    const l = row.link;
    const [already] = await tx
      .select({ id: memberships.id })
      .from(memberships)
      .where(and(eq(memberships.storeId, l.storeId), eq(memberships.userId, userId)));
    if (already) throw new RuleError(`Você já tem acesso a ${row.storeName}.`);
    // Marca como usado antes de criar o acesso: um convite vale para uma pessoa só.
    const used = await tx
      .update(accessLinks)
      .set({ usedAt: now, usedBy: userId })
      .where(and(eq(accessLinks.id, l.id), isNull(accessLinks.usedAt)))
      .returning({ id: accessLinks.id });
    if (!used.length) throw new RuleError("Este convite já foi usado.");
    await tx.insert(memberships).values({ storeId: l.storeId, userId, role: l.role ?? "staff", professionalId: l.professionalId });
    await audit(tx, { storeId: l.storeId, userId, action: "invite.accept", entity: "access_link", entityId: l.id, data: { role: l.role } });
    return { storeId: l.storeId, storeName: row.storeName };
  });
}

/* ---------------------------------------------------------------------------
 * Nova senha gerada pelo dono (enquanto o sistema não envia e-mail)
 * ------------------------------------------------------------------------- */

/**
 * Só para quem participa apenas desta loja: assim o dono de uma loja nunca consegue
 * trocar a senha de alguém que também é de outra loja (ou de outro dono).
 */
export async function createResetLink(db: Db, actor: Actor, membershipId: string, now: Date = new Date()) {
  assertCan(actor, "team.manage");
  return db.transaction(async (tx) => {
    const m = await ownMembership(tx, actor, membershipId);
    if (m.userId === actor.userId) throw new RuleError("Para trocar a sua senha, use Minha conta.");
    const [others] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(memberships)
      .where(and(eq(memberships.userId, m.userId), ne(memberships.storeId, actor.storeId)));
    if (others.n > 0) {
      throw new RuleError("Esta pessoa também usa outra loja. Ela mesma precisa trocar a senha em Minha conta.");
    }
    // Um link por vez: os anteriores deixam de valer.
    await tx.delete(accessLinks).where(and(eq(accessLinks.userId, m.userId), eq(accessLinks.kind, "reset"), isNull(accessLinks.usedAt)));
    const { token, hash } = newToken();
    await tx.insert(accessLinks).values({
      storeId: actor.storeId,
      kind: "reset",
      tokenHash: hash,
      userId: m.userId,
      expiresAt: new Date(now.getTime() + RESET_HOURS * 3_600_000),
      createdBy: actor.userId,
    });
    await audit(tx, { storeId: actor.storeId, userId: actor.userId, action: "member.reset_link", entity: "membership", entityId: m.id });
    return { token };
  });
}

/** Grava a nova senha (já com hash) e encerra as sessões abertas da pessoa. */
export async function consumeResetLink(db: Db, token: string, passwordHash: string, now: Date = new Date()) {
  return db.transaction(async (tx) => {
    const row = await readLink(tx, token, "reset", now);
    if (!row?.link.userId) throw new RuleError("Este link não vale mais. Peça um novo a quem administra a loja.");
    const userId = row.link.userId;
    const used = await tx
      .update(accessLinks)
      .set({ usedAt: now, usedBy: userId })
      .where(and(eq(accessLinks.id, row.link.id), isNull(accessLinks.usedAt)))
      .returning({ id: accessLinks.id });
    if (!used.length) throw new RuleError("Este link já foi usado.");
    const updated = await tx
      .update(account)
      .set({ password: passwordHash, updatedAt: now })
      .where(and(eq(account.userId, userId), eq(account.providerId, "credential")))
      .returning({ id: account.id });
    if (!updated.length) throw new RuleError("Esta conta não usa senha.");
    await tx.delete(session).where(eq(session.userId, userId));
    await audit(tx, { storeId: row.link.storeId, userId, action: "user.password_reset", entity: "user", entityId: userId });
    return { email: (await tx.select({ email: user.email }).from(user).where(eq(user.id, userId)))[0]?.email ?? null };
  });
}

/* ---------------------------------------------------------------------------
 * Minha conta: trocar e-mail (confirmado com a senha)
 * ------------------------------------------------------------------------- */

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, "E-mail muito longo.")
  .refine((v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Informe um e-mail válido.");

export async function passwordHashOf(db: Reader, userId: string) {
  const [a] = await db
    .select({ password: account.password })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, "credential")));
  return a?.password ?? null;
}

export async function changeEmail(db: Db, userId: string, newEmail: string) {
  const r = emailSchema.safeParse(newEmail);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  const email = r.data;
  await db.transaction(async (tx) => {
    const [taken] = await tx
      .select({ id: user.id })
      .from(user)
      .where(and(sql`lower(${user.email}) = ${email}`, ne(user.id, userId)));
    if (taken) throw new RuleError("Este e-mail já está em uso em outra conta.");
    await tx.update(user).set({ email, emailVerified: false, updatedAt: new Date() }).where(eq(user.id, userId));
  });
  return email;
}

export type MemberRole = Role;
