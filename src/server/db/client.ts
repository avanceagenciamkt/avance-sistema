import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

/**
 * DATABASE_URL começando com postgres:// usa um Postgres de verdade (produção).
 * Sem ela, usa o PGlite: um Postgres embutido que grava na pasta .data/ (desenvolvimento).
 */
export function createDb(url = process.env.DATABASE_URL) {
  if (url && /^postgres(ql)?:\/\//.test(url)) {
    const client = postgres(url, { max: 10, prepare: false });
    return drizzlePostgres(client, { schema });
  }
  const dir = url?.startsWith("memory://") ? undefined : (url ?? "./.data/pglite");
  if (dir) mkdirSync(dirname(dir), { recursive: true });
  return drizzlePglite(new PGlite(dir), { schema }) as unknown as ReturnType<
    typeof drizzlePostgres<typeof schema>
  >;
}

export type Db = ReturnType<typeof createDb>;
