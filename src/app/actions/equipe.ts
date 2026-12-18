"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { requireActor } from "@/server/auth/actor";
import { auth } from "@/server/auth/auth";
import { ACTIVE_STORE_COOKIE, requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import type { Role } from "@/server/db/schema";
import { RuleError, userMessage } from "@/server/errors";
import {
  acceptInvite,
  changeEmail,
  consumeResetLink,
  createInvite,
  createResetLink,
  passwordHashOf,
  removeMember,
  revokeInvite,
  updateMember,
} from "@/server/members";
import type { Result } from "./agencia";

/**
 * Roda a regra e devolve erro legível. Nas páginas públicas (convite e nova senha) não
 * revalida: o link acabou de ser usado e a página se redesenharia como "link inválido".
 */
async function attempt<T>(fn: () => Promise<T>, revalidate = true): Promise<Result<T>> {
  try {
    const data = await fn();
    if (revalidate) revalidatePath("/app", "layout");
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: userMessage(err) };
  }
}

function checkPassword(password: string) {
  if (password.length < 8) throw new RuleError("A senha precisa ter pelo menos 8 caracteres.");
  if (password.length > 128) throw new RuleError("A senha pode ter no máximo 128 caracteres.");
}

/* Equipe (dono) */

export async function createInviteAction(input: { role: Role; professionalId: string | null; label: string }) {
  const { actor } = await requireActor("team.manage");
  return attempt(async () => ({ token: (await createInvite(db, actor, input)).token }));
}
export async function revokeInviteAction(id: string) {
  const { actor } = await requireActor("team.manage");
  return attempt(() => revokeInvite(db, actor, id));
}
export async function updateMemberAction(id: string, input: { role: Role; professionalId: string | null }) {
  const { actor } = await requireActor("team.manage");
  return attempt(() => updateMember(db, actor, id, input));
}
export async function removeMemberAction(id: string) {
  const { actor } = await requireActor("team.manage");
  return attempt(() => removeMember(db, actor, id));
}
export async function createResetLinkAction(membershipId: string) {
  const { actor } = await requireActor("team.manage");
  return attempt(() => createResetLink(db, actor, membershipId));
}

/* Convite e nova senha (páginas públicas) */

export async function acceptInviteAction(token: string) {
  const user = await requireUser();
  return attempt(async () => {
    const r = await acceptInvite(db, user.id, token);
    (await cookies()).set(ACTIVE_STORE_COOKIE, r.storeId, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
    return { storeName: r.storeName };
  }, false);
}

export async function resetPasswordAction(token: string, password: string) {
  return attempt(async () => {
    checkPassword(password);
    const ctx = await auth.$context;
    return consumeResetLink(db, token, await ctx.password.hash(password));
  }, false);
}

/* Minha conta */

export async function updateNameAction(name: string) {
  await requireUser();
  return attempt(async () => {
    const clean = name.trim();
    if (clean.length < 2 || clean.length > 60) throw new RuleError("Informe o seu nome (até 60 caracteres).");
    await auth.api.updateUser({ body: { name: clean }, headers: await headers() });
    return null;
  });
}

export async function changeEmailAction(newEmail: string, password: string) {
  const user = await requireUser();
  return attempt(async () => {
    const hash = await passwordHashOf(db, user.id);
    const ctx = await auth.$context;
    if (!hash || !(await ctx.password.verify({ hash, password }))) throw new RuleError("Senha atual incorreta.");
    return { email: await changeEmail(db, user.id, newEmail) };
  });
}

export async function changePasswordAction(currentPassword: string, newPassword: string) {
  await requireUser();
  return attempt(async () => {
    checkPassword(newPassword);
    try {
      await auth.api.changePassword({
        body: { currentPassword, newPassword, revokeOtherSessions: true },
        headers: await headers(),
      });
    } catch {
      throw new RuleError("Senha atual incorreta.");
    }
    return null;
  });
}
