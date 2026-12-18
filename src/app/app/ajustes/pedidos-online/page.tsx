import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { formatDate } from "@/lib/dates";
import { centsToInput } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { SEGMENT_INFO } from "@/lib/segments";
import { requireStore } from "@/server/auth/session";
import { getBookingConfig, listClosures } from "@/server/booking";
import { listServices } from "@/server/catalog";
import { db } from "@/server/db";
import { photoIds } from "@/server/photos";
import { Card, CardHeader, PageHeader } from "@/ui/surface";
import { Closures } from "../agendamento/closures";
import { OrdersForm } from "./orders-form";

export const metadata: Metadata = { title: "Pedidos online" };

export default async function OnlineOrdersSettingsPage() {
  const { store } = await requireStore("settings.edit");
  if (SEGMENT_INFO[store.segment].flow !== "pedidos") redirect("/app/ajustes");
  const [config, products, closures, photos] = await Promise.all([
    getBookingConfig(db, store),
    listServices(db, store.id),
    listClosures(db, store.id),
    photoIds(db, store.id),
  ]);

  return (
    <>
      <PageHeader
        back={{ href: "/app/ajustes", label: "Ajustes" }}
        title="Pedidos online"
        description="Um link com o seu cardápio para o cliente pedir sozinho. O pedido cai direto em Pedidos."
      />
      <div className="flex max-w-3xl flex-col gap-6">
        <OrdersForm
          saved={config.saved}
          initial={{
            enabled: config.enabled,
            slug: config.slug,
            hours: config.hours,
            slotMin: config.slotMin,
            minNoticeMin: config.minNoticeMin,
            maxDays: config.maxDays,
            // Comida feita sem conferir vira prejuízo: a sugestão é aceitar cada pedido.
            autoConfirm: config.saved ? config.autoConfirm : false,
            contactPhone: formatPhone(config.contactPhone),
            pickup: config.pickup,
            delivery: config.delivery,
            deliveryFee: config.deliveryFeeCents ? centsToInput(config.deliveryFeeCents) : "",
            deliveryArea: config.deliveryArea ?? "",
            minOrder: config.minOrderCents ? centsToInput(config.minOrderCents) : "",
            maxPerSlot: config.maxPerSlot,
            products: products.map((p) => ({ id: p.id, online: p.onlineBooking, description: p.description ?? "" })),
          }}
          names={Object.fromEntries(products.map((p) => [p.id, p.name]))}
          photos={Object.fromEntries(photos)}
        />
        <Card>
          <CardHeader title="Folgas e feriados" description="Dias em que o link não aceita pedidos. O que já foi pedido continua valendo." />
          <Closures
            professionals={[]}
            closures={closures.map((c) => ({
              id: c.id,
              who: "Loja inteira",
              when: c.startDay === c.endDay ? formatDate(c.startDay) : `${formatDate(c.startDay)} a ${formatDate(c.endDay)}`,
            }))}
          />
        </Card>
      </div>
    </>
  );
}
