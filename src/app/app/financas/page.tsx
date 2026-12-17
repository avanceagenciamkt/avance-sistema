import type { Metadata } from "next";
import { requireStore } from "@/server/auth/session";
import { ComingSoon } from "../coming-soon";

export const metadata: Metadata = { title: "Finanças" };

export default async function Page() {
  await requireStore("finance.view");
  return (
    <ComingSoon
      title="Finanças"
      description="Contas, equipe, insumos e resultado do mês."
      next="Etapa seguinte, depois do Painel."
    />
  );
}
