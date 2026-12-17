import type { Metadata } from "next";
import { requireStore } from "@/server/auth/session";
import { ComingSoon } from "../coming-soon";

export const metadata: Metadata = { title: "Caixa" };

export default async function Page() {
  await requireStore("cash.operate");
  return (
    <ComingSoon
      title="Caixa"
      description="Abertura, sangria, suprimento e fechamento."
      next="Próxima etapa: caixa por turno com conferência."
    />
  );
}
