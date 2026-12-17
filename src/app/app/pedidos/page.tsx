import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SEGMENT_INFO } from "@/lib/segments";
import { requireStore } from "@/server/auth/session";
import { ComingSoon } from "../coming-soon";

export const metadata: Metadata = { title: "Pedidos" };

export default async function Page() {
  const { store } = await requireStore();
  if (SEGMENT_INFO[store.segment].flow !== "pedidos") redirect("/app");
  return (
    <ComingSoon
      title="Pedidos"
      description="Encomendas de retirada e entrega."
      next="Próxima etapa: pedidos por itens, com retirada ou entrega e confirmação por WhatsApp."
    />
  );
}
