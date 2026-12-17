import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SEGMENT_INFO } from "@/lib/segments";
import { requireStore } from "@/server/auth/session";
import { ComingSoon } from "../coming-soon";

export const metadata: Metadata = { title: "Agenda" };

export default async function Page() {
  const { store } = await requireStore();
  if (SEGMENT_INFO[store.segment].flow !== "agenda") redirect("/app");
  return (
    <ComingSoon
      title="Agenda"
      description="Horários do dia por profissional."
      next="Próxima etapa: agenda em grade por profissional, com duração e aviso de conflito."
    />
  );
}
