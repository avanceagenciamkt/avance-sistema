import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { redirect } from "next/navigation";
import { addDays, formatLongDay, isDay, localDay, localTime } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { SEGMENT_INFO } from "@/lib/segments";
import { can } from "@/server/auth/permissions";
import { requireStore } from "@/server/auth/session";
import { db } from "@/server/db";
import { ordersOfDay } from "@/server/orders";
import { LinkButton } from "@/ui/button";
import { PageHeader } from "@/ui/surface";
import { DayNav } from "../day-nav";
import { OrdersBoard, type OrderCard } from "./board";

export const metadata: Metadata = { title: "Pedidos" };

export default async function OrdersPage({ searchParams }: PageProps<"/app/pedidos">) {
  const { store, role } = await requireStore("orders.edit");
  if (SEGMENT_INFO[store.segment].flow !== "pedidos") redirect("/app");
  const sp = await searchParams;
  const today = localDay();
  const day = isDay(sp.dia) ? sp.dia : today;
  const canViewPhone = can(role, "customers.viewPhone");

  const rows = await ordersOfDay(db, store.id, day);
  const orders: OrderCard[] = rows.map((r) => ({
    id: r.order.id,
    customerId: r.order.customerId,
    customerName: r.customerName,
    customerPhone: canViewPhone ? r.customerPhone : null,
    time: localTime(r.order.scheduledFor),
    fulfillment: r.order.fulfillment,
    address: r.order.address,
    deliveryFeeCents: r.order.deliveryFeeCents,
    totalCents: r.order.totalCents,
    status: r.order.status,
    notes: r.order.notes,
    items: r.items.map((i) => ({ description: i.description, quantity: i.quantity })),
  }));
  const live = orders.filter((o) => o.status !== "canceled");
  const total = live.reduce((n, o) => n + o.totalCents, 0);

  return (
    <>
      <PageHeader
        title="Pedidos"
        description={`${live.length} ${live.length === 1 ? "pedido" : "pedidos"}${
          can(role, "reports.view") ? ` · ${formatBRL(total)}` : ""
        }`}
        action={
          day >= today ? (
            <LinkButton href={`/app/pedidos/novo?dia=${day}`}>
              <Plus aria-hidden className="size-[18px]" />
              Novo pedido
            </LinkButton>
          ) : null
        }
      />
      <div className="mb-4">
        <DayNav
          basePath="/app/pedidos"
          day={day}
          today={today}
          prev={addDays(day, -1)}
          next={addDays(day, 1)}
          label={formatLongDay(day)}
        />
      </div>
      <OrdersBoard
        key={day}
        orders={orders}
        storeName={store.name}
        loyalty={{ enabled: store.loyaltyEnabled, total: store.loyaltyTotal, reward: store.loyaltyReward }}
        canSell={can(role, "sales.create")}
      />
    </>
  );
}
