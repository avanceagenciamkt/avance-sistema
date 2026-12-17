import type { Metadata } from "next";
import { requireStore } from "@/server/auth/session";
import { ComingSoon } from "../coming-soon";

export const metadata: Metadata = { title: "Clientes" };

export default async function Page() {
  await requireStore("customers.view");
  return (
    <ComingSoon
      title="Clientes"
      description="Cadastro, histórico e fidelidade."
      next="Próxima etapa: busca, cadastro, edição e exclusão de clientes."
    />
  );
}
