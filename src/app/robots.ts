import type { MetadataRoute } from "next";

/** O sistema é privado: só a página inicial e as de entrada podem aparecer em buscadores. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/app/", "/api/"] },
  };
}