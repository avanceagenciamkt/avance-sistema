import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { Db } from "@/server/db/client";
import * as schema from "@/server/db/schema";

/** Banco novo em memória, com todas as migrações aplicadas. */
export async function testDb(): Promise<Db> {
  const db = drizzle(new PGlite(), { schema });
  await migrate(db, { migrationsFolder: "./drizzle" });
  return db as unknown as Db;
}

export async function createUser(db: Db, name: string) {
  const [u] = await db
    .insert(schema.user)
    .values({ id: crypto.randomUUID(), name, email: `${crypto.randomUUID()}@teste.local` })
    .returning();
  return u;
}
