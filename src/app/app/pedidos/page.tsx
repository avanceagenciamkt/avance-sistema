import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { redirect } from "next/navigation";
import { addDays, formatLongDay, isDay, localDay, localTime } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { SEGMENT_INFO } from "@/lib/segments";
import { can } from "@/server/auth/permissions";
import { requireStore } from "@/server/auth/session";
import { db } from "@/server/db";
import { getBookingConfig } from "@/server/booking";
import { orderMenu, ordersAwaiting } from "@/server/online-orders";
import { ordersOfDay } from "@/server/orders";
import { LinkButton } from "@/ui/button";
import { PageHeader } from "@/ui/surface";
import { AlertPrompt } from "../alerts";
import { DayNav } from "../day-nav";
import { OrdersBoard, type OrderCard } from "./board";
import { OnlineOrders } from "./online-inbox";
import { SoldOut } from "./sold-out";

export const metadata: Metadata = { title: "Pedidos" };

export default async function OrdersPage({ searchParams }: PageProps<"/app/pedidos">) {
  const { store, role } = await requireStore("orders.edit");
  if (SEGMENT_INFO[store.segment].flow !== "pedidos") redirect("/app");
  const sp = await searchParams;
  const today = localDay();
  const day = isDay(sp.dia) ? sp.dia : today;
  const canViewPhone = can(role, "customers.viewPhone");

  const [rows, awaiting, config, menu] = await Promise.all([
    ordersOfDay(db, store.id, day),
    ordersAwaiting(db, store.id),
    getBookingConfig(db, store),
    orderMenu(db, store.id),
  ]);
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
    online: r.order.source === "online",
    awaiting: r.order.awaitingApproval,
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
      {config.enabled ? <AlertPrompt what="pedido" /> : null}
      {config.enabled || awaiting.length ? (
        <OnlineOrders
          storeName={store.name}
          items={awaiting.map((a) => {
            const d = localDay(a.order.scheduledFor);
            return {
              id: a.order.id,
              when: `${d === today ? "hoje" : formatLongDay(d).toLowerCase()} às ${localTime(a.order.scheduledFor)}`,
              customerName: a.customerName,
              customerPhone: canViewPhone ? a.customerPhone : null,
              items: a.items,
              totalCents: a.order.totalCents,
              where: a.order.fulfillment === "delivery" ? `Entrega: ${a.order.address}` : "Retirada",
              notes: a.order.notes,
            };
          })}
        />
      ) : null}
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
      {config.enabled ? <SoldOut products={menu.map((p) => ({ id: p.id, name: p.name, gone: p.soldOutOn === today }))} /> : null}
    </>
  );
}
