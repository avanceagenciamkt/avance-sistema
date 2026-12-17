import "server-only";
import { z } from "zod";
import { SEGMENT_INFO } from "@/lib/segments";
import { audit } from "@/server/audit";
import type { Db } from "@/server/db/client";
import { DEFAULT_SERVICES } from "@/server/catalog";
import { memberships, SEGMENTS, services, stores } from "@/server/db/schema";

export const newStoreSchema = z.object({
  storeName: z
    .string()
    .trim()
    .min(2, "Informe o nome da loja.")
    .max(60, "Use no máximo 60 caracteres."),
  segment: z.enum(SEGMENTS, { error: "Escolha o tipo de negócio." }),
});

export type NewStore = z.infer<typeof newStoreSchema>;

/** Cria a loja e torna o usuário dono dela, numa única transação, com registro de auditoria. */
export async function createStoreForUser(db: Db, userId: string, input: NewStore) {
  return db.transaction(async (tx) => {
    const [store] = await tx
      .insert(stores)
      .values({
        name: input.storeName,
        segment: input.segment,
        accentColor: SEGMENT_INFO[input.segment].defaultAccent,
      })
      .returning();
    await tx.insert(memberships).values({ storeId: store.id, userId, role: "owner" });
    await tx.insert(services).values(
      DEFAULT_SERVICES[input.segment].map((s, i) => ({ ...s, storeId: store.id, sortOrder: i + 1 })),
    );
    await audit(tx, {
      storeId: store.id,
      userId,
      action: "store.create",
      entity: "store",
      entityId: store.id,
      data: { name: store.name, segment: store.segment },
    });
    return store;
  });
}
