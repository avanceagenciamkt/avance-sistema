import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { addDays, formatLongDay, isDay, localDay, localTime, minutesOfDay } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { SEGMENT_INFO } from "@/lib/segments";
import { appointmentsOfDay } from "@/server/agenda";
import { can } from "@/server/auth/permissions";
import { requireStore } from "@/server/auth/session";
import { listServices } from "@/server/catalog";
import { db } from "@/server/db";
import { listProfessionals } from "@/server/team";
import { PageHeader } from "@/ui/surface";
import { DayNav } from "../day-nav";
import { AgendaBoard, type Appt } from "./board";

export const metadata: Metadata = { title: "Agenda" };

export default async function AgendaPage({ searchParams }: PageProps<"/app/agenda">) {
  const { store, role } = await requireStore("agenda.edit");
  if (SEGMENT_INFO[store.segment].flow !== "agenda") redirect("/app");
  const sp = await searchParams;
  const today = localDay();
  const day = isDay(sp.dia) ? sp.dia : today;

  const [rows, team, services] = await Promise.all([
    appointmentsOfDay(db, store.id, day),
    listProfessionals(db, store.id),
    listServices(db, store.id),
  ]);
  const canViewPhone = can(role, "customers.viewPhone");
  const appts: Appt[] = rows.map((r) => ({
    id: r.appointment.id,
    customerId: r.appointment.customerId,
    customerName: r.customerName,
    customerPhone: canViewPhone ? r.customerPhone : null,
    customerStamps: r.customerStamps,
    professionalId: r.appointment.professionalId,
    professionalName: r.professionalName,
    serviceId: r.appointment.serviceId,
    serviceName: r.appointment.serviceName,
    priceCents: r.appointment.priceCents,
    start: localTime(r.appointment.startsAt),
    end: localTime(r.appointment.endsAt),
    startMin: minutesOfDay(r.appointment.startsAt),
    // Se passar da meia-noite, corta no fim do dia.
    endMin: Math.min(
      24 * 60,
      minutesOfDay(r.appointment.startsAt) +
        Math.round((r.appointment.endsAt.getTime() - r.appointment.startsAt.getTime()) / 60_000),
    ),
    status: r.appointment.status,
    notes: r.appointment.notes,
  }));
  const active = appts.filter((a) => a.status !== "canceled" && a.status !== "no_show");
  const expected = active.reduce((n, a) => n + a.priceCents, 0);

  return (
    <>
      <PageHeader
        title="Agenda"
        description={`${active.length} ${active.length === 1 ? "atendimento" : "atendimentos"}${
          can(role, "reports.view") ? ` · ${formatBRL(expected)} previstos` : ""
        }`}
      />
      <div className="mb-4">
        <DayNav
          basePath="/app/agenda"
          day={day}
          today={today}
          prev={addDays(day, -1)}
          next={addDays(day, 1)}
          label={formatLongDay(day)}
        />
      </div>
      <AgendaBoard
        key={day}
        day={day}
        isPast={day < today}
        nowMin={day === today ? minutesOfDay(new Date()) : null}
        appts={appts}
        professionals={team.map((p) => ({ id: p.id, name: p.name }))}
        services={services.map((s) => ({ id: s.id, name: s.name, priceCents: s.priceCents, durationMin: s.durationMin }))}
        loyalty={{ enabled: store.loyaltyEnabled, total: store.loyaltyTotal, reward: store.loyaltyReward }}
        storeName={store.name}
        canCreateCustomer={can(role, "customers.edit")}
        canSell={can(role, "sales.create")}
      />
    </>
  );
}
