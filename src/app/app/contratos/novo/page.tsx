import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { localDay } from "@/lib/dates";
import { SEGMENT_INFO } from "@/lib/segments";
import { listServiceSteps } from "@/server/agency";
import { can } from "@/server/auth/permissions";
import { requireStore } from "@/server/auth/session";
import { listServices } from "@/server/catalog";
import { getCustomer } from "@/server/customers";
import { db } from "@/server/db";
import { PageHeader } from "@/ui/surface";
import { ContractForm } from "../contract-form";

export const metadata: Metadata = { title: "Novo contrato" };

export default async function NewContractPage({ searchParams }: PageProps<"/app/contratos/novo">) {
  const { store, role } = await requireStore("contracts.edit");
  if (SEGMENT_INFO[store.segment].flow !== "projetos") redirect("/app");
  const sp = await searchParams;
  const today = localDay();
  const [services, steps] = await Promise.all([listServices(db, store.id), listServiceSteps(db, store.id)]);
  const preset = typeof sp.cliente === "string" ? await getCustomer(db, store.id, sp.cliente) : null;
  const day = Math.min(Number(today.slice(8, 10)), 28);

  return (
    <>
      <PageHeader
        back={{ href: "/app/contratos", label: "Contratos" }}
        title="Novo contrato"
        description="Monte o pacote mensal. Todo mês ele vira um projeto com as entregas e etapas, e a mensalidade entra em Cobranças."
      />
      <ContractForm
        leadId={typeof sp.lead === "string" ? sp.lead : undefined}
        initialCustomer={preset ? { id: preset.id, name: preset.name, phone: null, stamps: 0 } : null}
        canCreateCustomer={can(role, "customers.edit")}
        services={services
          .filter((s) => s.active)
          .map((s) => ({ id: s.id, name: s.name, priceCents: s.priceCents, steps: steps.filter((x) => x.serviceId === s.id).map((x) => x.name) }))}
        initial={{
          title: "Gestão de redes sociais",
          monthly: "",
          billingDay: day,
          startDate: today,
          endDate: "",
          spread: true,
          notes: "",
          items: [],
        }}
      />
    </>
  );
}
