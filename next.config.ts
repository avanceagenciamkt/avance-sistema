import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // O sistema é todo atrás de login e lê o banco a cada pedido: renderização dinâmica,
  // sem Cache Components por enquanto (menos risco de mostrar dado de outra sessão).
  poweredByHeader: false,
  experimental: {
    // Importação do backup do app antigo: o arquivo (sem fotos) pode passar de 1 MB.
    serverActions: { bodySizeLimit: "8mb" },
  },
  // PGlite carrega WebAssembly e arquivos próprios: não deve ser empacotado.
  serverExternalPackages: ["@electric-sql/pglite"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // Só HTTPS por 2 anos (o navegador ignora em http://localhost).
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
