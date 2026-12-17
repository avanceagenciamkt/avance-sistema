import "server-only";
import { createDb, type Db } from "./client";

/**
 * Conexão única por processo, aberta só no primeiro uso. Assim o `next build`
 * (que carrega os módulos para analisar as rotas) não abre o banco local,
 * que pode estar em uso pelo `next dev`.
 * Em desenvolvimento o Next recarrega módulos, então guardamos a instância em globalThis.
 */
const g = globalThis as unknown as { __avanceDb?: Db };

function instance(): Db {
  if (!g.__avanceDb) g.__avanceDb = createDb();
  return g.__avanceDb;
}

export const db: Db = new Proxy({} as Db, {
  get(_, prop) {
    const real = instance();
    const value = Reflect.get(real, prop, real);
    return typeof value === "function" ? value.bind(real) : value;
  },
});

export * as schema from "./schema";
