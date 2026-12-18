import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { formatDate } from "@/lib/dates";
import { formatPhone } from "@/lib/phone";
import { SEGMENT_INFO } from "@/lib/segments";
import { requireStore } from "@/server/auth/session";
import { getBookingConfig, listClosures } from "@/server/booking";
import { listServices } from "@/server/catalog";
import { db } from "@/server/db";
import { listProfessionals } from "@/server/team";
import { Card, CardHeader, PageHeader } from "@/ui/surface";
import { BookingForm } from "./booking-form";
import { Closures } from "./closures";

export const metadata: Metadata = { title: "Agendamento online" };

export default async function BookingSettingsPage() {
  const { store } = await requireStore("settings.edit");
  if (SEGMENT_INFO[store.segment].flow !== "agenda") redirect("/app/ajustes");
  const [config, services, pros, closures] = await Promise.all([
    getBookingConfig(db, store),
    listServices(db, store.id),
    listProfessionals(db, store.id),
    listClosures(db, store.id),
  ]);

  return (
    <>
      <PageHeader
        back={{ href: "/app/ajustes", label: "Ajustes" }}
        title="Agendamento online"
        description="Um link para o cliente marcar sozinho. O que ele marca cai direto na sua Agenda."
      />
      <div className="flex max-w-3xl flex-col gap-6">
        <BookingForm
          saved={config.saved}
          initial={{
            enabled: config.enabled,
            slug: config.slug,
            hours: config.hours,
            slotMin: config.slotMin,
            minNoticeMin: config.minNoticeMin,
            maxDays: config.maxDays,
            autoConfirm: config.autoConfirm,
            contactPhone: formatPhone(config.contactPhone),
            serviceIds: services.filter((s) => s.onlineBooking).map((s) => s.id),
            professionalDays: Object.fromEntries(pros.map((p) => [p.id, p.bookingDays ?? [0, 1, 2, 3, 4, 5, 6]])),
          }}
          services={services.map((s) => ({ id: s.id, name: s.name, durationMin: s.durationMin }))}
          professionals={pros.map((p) => ({ id: p.id, name: p.name }))}
        />
        <Card>
          <CardHeader
            title="Folgas, feriados e férias"
            description="Dias em que o link não oferece horários. O que já está marcado continua na Agenda."
          />
          <Closures
            professionals={pros.map((p) => ({ id: p.id, name: p.name }))}
            closures={closures.map((c) => ({
              id: c.id,
              who: c.professionalName ?? "Loja inteira",
              when: c.startDay === c.endDay ? formatDate(c.startDay) : `${formatDate(c.startDay)} a ${formatDate(c.endDay)}`,
            }))}
          />
        </Card>
      </div>
    </>
  );
}
