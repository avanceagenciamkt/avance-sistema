import "server-only";
import { formatPhone } from "@/lib/phone";
import type { Actor } from "@/server/errors";
import type { Role } from "@/server/db/schema";
import { can, type Permission } from "./permissions";
import { requireStore, type StoreContext } from "./session";

export function actorOf(ctx: StoreContext): Actor {
  return { storeId: ctx.store.id, userId: ctx.user.id, role: ctx.role };
}

/** Para Server Actions: exige login, loja ativa e (se pedido) a permissão. */
export async function requireActor(permission?: Permission) {
  const ctx = await requireStore(permission);
  return { ctx, actor: actorOf(ctx) };
}

/** Telefone completo só para quem tem permissão; os demais veem os 4 últimos dígitos. */
export function phoneFor(role: Role, digits: string | null): string | null {
  if (!digits) return null;
  if (can(role, "customers.viewPhone")) return formatPhone(digits);
  return `•••• ${digits.slice(-4)}`;
}
