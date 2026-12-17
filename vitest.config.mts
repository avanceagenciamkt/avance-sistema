import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // "server-only" impede importar no navegador; nos testes rodamos no Node.
      "server-only": fileURLToPath(new URL("./tests/empty.ts", import.meta.url)),
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    testTimeout: 30_000,
    // Cada arquivo cria um Postgres em memória e aplica todas as migrações: em paralelo, leva alguns segundos.
    hookTimeout: 60_000,
  },
});
