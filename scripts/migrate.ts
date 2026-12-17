/**
 * Aplica as migrações em ./drizzle no banco configurado (PGlite local ou DATABASE_URL).
 * Uso: npm run db:migrate
 */
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import { migrate as migratePostgres } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

// Migrações precisam de conexão direta (sem pooler). No Neon: DATABASE_URL_UNPOOLED.
const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
const migrationsFolder = "./drizzle";

async function main() {
  if (url && /^postgres(ql)?:\/\//.test(url)) {
    const client = postgres(url, { max: 1 });
    await migratePostgres(drizzlePostgres(client), { migrationsFolder });
    await client.end();
  } else {
    if (process.env.NETLIFY || process.env.CI) {
      throw new Error("DATABASE_URL não configurada no servidor de publicação.");
    }
    const dir = url ?? "./.data/pglite";
    mkdirSync(dirname(dir), { recursive: true });
    const pg = new PGlite(dir);
    await migratePglite(drizzlePglite(pg), { migrationsFolder });
    await pg.close();
  }
  console.log("Migrações aplicadas.");
}

main().catch((err) => {
  console.error("Falha ao aplicar migrações:", err);
  process.exit(1);
});
