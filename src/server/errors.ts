import type { Role } from "@/server/db/schema";
import { can, type Permission } from "@/server/auth/permissions";

/** Erro de regra de negócio: a mensagem é mostrada para a pessoa como está. */
export class RuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RuleError";
  }
}

/** Quem está agindo e em qual loja. Toda regra de negócio recebe isto. */
export type Actor = { storeId: string; userId: string; role: Role };

export function assertCan(actor: Actor, permission: Permission) {
  if (!can(actor.role, permission)) throw new RuleError("Você não tem permissão para fazer isso.");
}

/** Violação de índice único do Postgres. */
export function isUniqueViolation(err: unknown, constraint?: string): boolean {
  let e: unknown = err;
  for (let i = 0; i < 3 && e; i++) {
    const x = e as { code?: string; constraint?: string; constraint_name?: string; cause?: unknown; message?: string };
    if (x.code === "23505") {
      const name = x.constraint ?? x.constraint_name ?? x.message ?? "";
      return !constraint || name.includes(constraint);
    }
    e = x.cause;
  }
  return false;
}

/** Converte qualquer erro em mensagem para a tela, sem vazar detalhes internos. */
export function userMessage(err: unknown, fallback = "Não foi possível salvar agora. Tente de novo."): string {
  if (err instanceof RuleError) return err.message;
  console.error(err);
  return fallback;
}
