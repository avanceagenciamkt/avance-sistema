import { Receipt } from "lucide-react";
import type { Metadata } from "next";
import { ROLE_LABEL } from "@/server/auth/permissions";
import { requireStore } from "@/server/auth/session";
import { Card, EmptyState, PageHeader } from "@/ui/surface";

export const metadata: Metadata = { title: "Balcão" };

function greeting(d = new Date()) {
  const h = Number(
    new Intl.DateTimeFormat("pt-BR", { hour: "numeric", hourCycle: "h23", timeZone: "America/Sao_Paulo" }).format(d),
  );
  return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}

export default async function BalcaoPage() {
  const { user, role } = await requireStore();
  const today = new Intl.DateTimeFormat("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "America/Sao_Paulo",
  }).format(new Date());

  return (
    <>
      <PageHeader
        title={`${greeting()}, ${user.name.split(" ")[0]}`}
        description={`${today.charAt(0).toUpperCase()}${today.slice(1)} · ${ROLE_LABEL[role]}`}
      />
      <Card>
        <EmptyState icon={<Receipt />} title="Atendimento no balcão">
          Aqui você vai buscar o cliente, registrar a venda e dar o carimbo. É a próxima parte em construção.
        </EmptyState>
      </Card>
    </>
  );
}
