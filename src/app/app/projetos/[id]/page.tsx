import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { localDay } from "@/lib/dates";
import { SEGMENT_INFO } from "@/lib/segments";
import { getProject, listServiceSteps, punctuality } from "@/server/agency";
import { can } from "@/server/auth/permissions";
import { requireStore } from "@/server/auth/session";
import { listServices } from "@/server/catalog";
import { db } from "@/server/db";
import { listProfessionals } from "@/server/team";
import { ProjectDetail } from "./project-detail";

export const metadata: Metadata = { title: "Projeto" };

export default async function ProjectPage({ params }: PageProps<"/app/projetos/[id]">) {
  const { store, role } = await requireStore("projects.edit");
  if (SEGMENT_INFO[store.segment].flow !== "projetos") redirect("/app");
  const { id } = await params;
  const [data, pros, services, templates] = await Promise.all([
    getProject(db, store.id, id),
    listProfessionals(db, store.id, { includeInactive: true }),
    listServices(db, store.id),
    listServiceSteps(db, store.id),
  ]);
  if (!data) notFound();
  const today = localDay();
  const seeMoney = can(role, "reports.view");

  return (
    <ProjectDetail
      today={today}
      seeMoney={seeMoney}
      canReceive={can(role, "sales.create") && seeMoney}
      project={{
        id: data.project.id,
        title: data.project.title,
        status: data.project.status,
        startDate: data.project.startDate,
        dueDate: data.project.dueDate,
        notes: data.project.notes,
        priceCents: data.project.priceCents,
        receivedCents: data.project.receivedCents,
        customerId: data.project.customerId,
        customerName: data.customerName,
        contract: data.project.contractId
          ? {
              id: data.project.contractId,
              baseCents: data.project.baseCents,
              billingDueDate: data.project.billingDueDate ? String(data.project.billingDueDate).slice(0, 10) : null,
            }
          : null,
      }}
      deliverables={data.deliverables.map((d) => ({
        id: d.id,
        title: d.title,
        priceCents: d.priceCents,
        dueDate: d.dueDate,
        state: punctuality(d.dueDate, d.completedAt, today),
        steps: d.steps.map((s) => ({
          id: s.id,
          name: s.name,
          professionalId: s.professionalId,
          professionalName: s.professionalName,
          payCents: s.payCents,
          dueDate: s.dueDate,
          status: s.status,
          state: punctuality(s.dueDate, s.completedAt, today),
          paid: s.paid,
        })),
      }))}
      professionals={pros.filter((p) => p.active).map((p) => ({ id: p.id, name: p.name }))}
      services={services.map((s) => ({
        id: s.id,
        name: s.name,
        steps: templates.filter((t) => t.serviceId === s.id).length,
      }))}
    />
  );
}
