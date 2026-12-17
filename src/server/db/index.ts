import "server-only";
import { createDb, type Db } from "./client";

/**
 * Conexão única por processo. Em desenvolvimento o Next recarrega módulos,
 * então guardamos a instância em globalThis para não abrir o banco várias vezes.
 */
const g = globalThis as unknown as { __avanceDb?: Db };

export const db: Db = g.__avanceDb ?? createDb();
if (process.env.NODE_ENV !== "production") g.__avanceDb = db;

export * as schema from "./schema";
