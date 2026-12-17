import "server-only";
import { and, asc, eq, max } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/client";
import { professionals } from "@/server/db/schema";
import { audit } from "@/server/audit";
import { assertCan, RuleError, type Actor } from "@/server/errors";

export async function listProfessionals(db: Pick<Db, "select">, storeId: string, opts: { includeInactive?: boolean } = {}) {
  return db
    .select()
    .from(professionals)
    .where(
      opts.includeInactive
        ? eq(professionals.storeId, storeId)
        : and(eq(professionals.storeId, storeId), eq(professionals.active, true)),
    )
    .orderBy(asc(professionals.sortOrder), asc(professionals.name));
}

const professionalSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome.").max(40, "Use no máximo 40 caracteres."),
  active: z.boolean().default(true),
  /** Omitido: não muda. */
  commissionPercent: z
    .number({ error: "Comissão inválida." })
    .int("Use um número inteiro de 0 a 100.")
    .min(0, "Use um número inteiro de 0 a 100.")
    .max(100, "Use um número inteiro de 0 a 100.")
    .optional(),
});

export async function saveProfessional(
  db: Db,
  actor: Actor,
  id: string | null,
  input: z.input<typeof professionalSchema>,
) {
  assertCan(actor, "settings.edit");
  const r = professionalSchema.safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  if (id) {
    return db.transaction(async (tx) => {
      const [before] = await tx
        .select()
        .from(professionals)
        .where(and(eq(professionals.id, id), eq(professionals.storeId, actor.storeId)));
      if (!before) throw new RuleError("Profissional não encontrado.");
      const [row] = await tx.update(professionals).set(r.data).where(eq(professionals.id, id)).returning();
      if (r.data.commissionPercent !== undefined && r.data.commissionPercent !== before.commissionPercent) {
        await audit(tx, {
          storeId: actor.storeId,
          userId: actor.userId,
          action: "professional.commission",
          entity: "professional",
          entityId: id,
          data: { from: before.commissionPercent, to: r.data.commissionPercent },
        });
      }
      return row;
    });
  }
  const [{ last }] = await db
    .select({ last: max(professionals.sortOrder) })
    .from(professionals)
    .where(eq(professionals.storeId, actor.storeId));
  const [row] = await db
    .insert(professionals)
    .values({
      storeId: actor.storeId,
      name: r.data.name,
      active: r.data.active,
      commissionPercent: r.data.commissionPercent ?? 0,
      sortOrder: (last ?? 0) + 1,
    })
    .returning();
  return row;
}
