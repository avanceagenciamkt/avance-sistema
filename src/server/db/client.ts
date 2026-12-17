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
    // Em produção cada instância do servidor abre poucas conexões; quem multiplica é o
    // pooler do provedor (endereço "-pooler" no Neon). prepare:false é exigido pelo pooler.
    const client = postgres(url, { max: 5, prepare: false, idle_timeout: 20, connect_timeout: 10 });
    return drizzlePostgres(client, { schema });
  }
  if (process.env.NODE_ENV === "production" && !url) {
    // Sem esta trava, um servidor publicado sem DATABASE_URL gravaria num banco local
    // descartável e perderia os dados a cada nova versão.
    throw new Error("DATABASE_URL não configurada. Em produção ela é obrigatória.");
  }
  const dir = url?.startsWith("memory://") ? undefined : (url ?? "./.data/pglite");
  if (dir) mkdirSync(dirname(dir), { recursive: true });
  return drizzlePglite(new PGlite(dir), { schema }) as unknown as ReturnType<
    typeof drizzlePostgres<typeof schema>
  >;
}

export type Db = ReturnType<typeof createDb>;
