import type { Metadata } from "next";
import { requireStore } from "@/server/auth/session";
import { ComingSoon } from "../coming-soon";

export const metadata: Metadata = { title: "Painel" };

export default async function Page() {
  await requireStore("reports.view");
  return (
    <ComingSoon
      title="Painel"
      description="Faturamento, atendimentos e ticket médio."
      next="Etapa seguinte, depois de Caixa e Agenda."
    />
  );
}
