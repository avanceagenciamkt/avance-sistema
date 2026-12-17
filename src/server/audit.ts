import "server-only";
import { auditLog } from "@/server/db/schema";
import type { Db } from "@/server/db/client";

type AuditEntry = {
  storeId: string;
  userId: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  data?: unknown;
};

/** Registra uma ação sensível. Aceita a transação em curso para gravar junto. */
export async function audit(tx: Pick<Db, "insert">, entry: AuditEntry) {
  await tx.insert(auditLog).values({
    storeId: entry.storeId,
    userId: entry.userId,
    action: entry.action,
    entity: entry.entity,
    entityId: entry.entityId ?? null,
    data: entry.data ?? null,
  });
}
