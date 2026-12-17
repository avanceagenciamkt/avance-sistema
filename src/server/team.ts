import "server-only";
import { and, asc, eq, max } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/client";
import { professionals } from "@/server/db/schema";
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
    const [row] = await db
      .update(professionals)
      .set(r.data)
      .where(and(eq(professionals.id, id), eq(professionals.storeId, actor.storeId)))
      .returning();
    if (!row) throw new RuleError("Profissional não encontrado.");
    return row;
  }
  const [{ last }] = await db
    .select({ last: max(professionals.sortOrder) })
    .from(professionals)
    .where(eq(professionals.storeId, actor.storeId));
  const [row] = await db
    .insert(professionals)
    .values({ storeId: actor.storeId, name: r.data.name, active: r.data.active, sortOrder: (last ?? 0) + 1 })
    .returning();
  return row;
}
