import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/server/db";
import { memberships, stores, type Role } from "@/server/db/schema";
import { auth } from "./auth";
import { can, type Permission } from "./permissions";

export const ACTIVE_STORE_COOKIE = "avance_loja";

/** Usuário logado ou null. Uma leitura por requisição. */
export const getCurrentUser = cache(async () => {
  const s = await auth.api.getSession({ headers: await headers() });
  if (!s) return null;
  return { id: s.user.id, name: s.user.name, email: s.user.email };
});

export type CurrentUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/entrar");
  return user;
}

export type StoreContext = {
  user: CurrentUser;
  store: typeof stores.$inferSelect;
  role: Role;
  /** Cadastro de profissional ligado a esta pessoa na loja (para "minhas tarefas"). */
  professionalId: string | null;
};

/**
 * Loja ativa do usuário e o papel dele nela. Toda tela e ação da loja passa por aqui:
 * é o que garante que ninguém enxerga dados de outra loja.
 */
export const getStoreContext = cache(async (): Promise<StoreContext | null> => {
  const user = await getCurrentUser();
  if (!user) return null;

  const wanted = (await cookies()).get(ACTIVE_STORE_COOKIE)?.value;
  const rows = await db
    .select({ store: stores, role: memberships.role, professionalId: memberships.professionalId })
    .from(memberships)
    .innerJoin(stores, eq(stores.id, memberships.storeId))
    .where(
      wanted
        ? and(eq(memberships.userId, user.id), eq(memberships.storeId, wanted))
        : eq(memberships.userId, user.id),
    )
    .orderBy(asc(memberships.createdAt))
    .limit(1);

  let row = rows[0];
  if (!row && wanted) {
    // Cookie aponta para uma loja que não é dele (ou foi removida): cai na primeira loja.
    [row] = await db
      .select({ store: stores, role: memberships.role, professionalId: memberships.professionalId })
      .from(memberships)
      .innerJoin(stores, eq(stores.id, memberships.storeId))
      .where(eq(memberships.userId, user.id))
      .orderBy(asc(memberships.createdAt))
      .limit(1);
  }
  if (!row) return null;
  return { user, store: row.store, role: row.role, professionalId: row.professionalId };
});

export async function requireStore(permission?: Permission): Promise<StoreContext> {
  const user = await requireUser();
  const ctx = await getStoreContext();
  if (!ctx) redirect("/nova-loja");
  if (ctx.store.status !== "active") redirect("/loja-suspensa");
  if (permission && !can(ctx.role, permission)) redirect("/app/sem-permissao");
  return { ...ctx, user };
}

/** Lojas de que a pessoa participa, para trocar de loja. */
export const listUserStores = cache(async (userId: string) =>
  db
    .select({ id: stores.id, name: stores.name })
    .from(memberships)
    .innerJoin(stores, eq(stores.id, memberships.storeId))
    .where(eq(memberships.userId, userId))
    .orderBy(asc(stores.name)),
);