import type { Metadata } from "next";
import { requireStore } from "@/server/auth/session";
import { ComingSoon } from "../coming-soon";

export const metadata: Metadata = { title: "Ajustes" };

export default async function Page() {
  await requireStore("settings.edit");
  return (
    <ComingSoon
      title="Ajustes"
      description="Loja, serviços, equipe e acessos."
      next="Próxima etapa: dados da loja, serviços e preços, equipe e convites."
    />
  );
}
