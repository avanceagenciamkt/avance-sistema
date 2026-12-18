import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { addDays, localDay } from "@/lib/dates";
import { SEGMENT_INFO } from "@/lib/segments";
import { listServiceSteps } from "@/server/agency";
import { can } from "@/server/auth/permissions";
import { requireStore } from "@/server/auth/session";
import { listServices } from "@/server/catalog";
import { getCustomer } from "@/server/customers";
import { db } from "@/server/db";
import { PageHeader } from "@/ui/surface";
import { ProjectForm } from "./project-form";

export const metadata: Metadata = { title: "Novo projeto" };

export default async function NewProjectPage({ searchParams }: PageProps<"/app/projetos/novo">) {
  const { store, role } = await requireStore("projects.edit");
  if (SEGMENT_INFO[store.segment].flow !== "projetos") redirect("/app");
  const sp = await searchParams;
  const today = localDay();
  const [services, steps] = await Promise.all([listServices(db, store.id), listServiceSteps(db, store.id)]);
  const preset = typeof sp.cliente === "string" ? await getCustomer(db, store.id, sp.cliente) : null;

  return (
    <>
      <PageHeader
        back={{ href: "/app/projetos", label: "Projetos" }}
        title="Novo projeto"
        description="Escolha os serviços: cada unidade vira uma entrega com as etapas padrão, que você ajusta depois."
      />
      <ProjectForm
        today={today}
        defaultDue={addDays(today, 30)}
        leadId={typeof sp.lead === "string" ? sp.lead : undefined}
        initialCustomer={preset ? { id: preset.id, name: preset.name, phone: null, stamps: 0 } : null}
        canCreateCustomer={can(role, "customers.edit")}
        seeMoney={can(role, "reports.view")}
        services={services.map((s) => ({
          id: s.id,
          name: s.name,
          priceCents: s.priceCents,
          steps: steps.filter((x) => x.serviceId === s.id).map((x) => x.name),
        }))}
      />
    </>
  );
}
