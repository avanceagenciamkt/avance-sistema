import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { isDay, localDay } from "@/lib/dates";
import { SEGMENT_INFO } from "@/lib/segments";
import { can } from "@/server/auth/permissions";
import { requireStore } from "@/server/auth/session";
import { listServices } from "@/server/catalog";
import { db } from "@/server/db";
import { PageHeader } from "@/ui/surface";
import { OrderForm } from "./order-form";

export const metadata: Metadata = { title: "Novo pedido" };

export default async function NewOrderPage({ searchParams }: PageProps<"/app/pedidos/novo">) {
  const { store, role } = await requireStore("orders.edit");
  if (SEGMENT_INFO[store.segment].flow !== "pedidos") redirect("/app");
  const sp = await searchParams;
  const today = localDay();
  const day = isDay(sp.dia) && sp.dia >= today ? sp.dia : today;
  const services = await listServices(db, store.id);

  return (
    <>
      <PageHeader back={{ href: "/app/pedidos", label: "Pedidos" }} title="Novo pedido" description="Encomenda para retirada ou entrega. O valor é recebido na entrega." />
      <OrderForm
        today={today}
        initialDay={day}
        services={services.map((s) => ({ id: s.id, name: s.name, priceCents: s.priceCents }))}
        canCreateCustomer={can(role, "customers.edit")}
        loyaltyTotal={store.loyaltyEnabled ? store.loyaltyTotal : null}
      />
    </>
  );
}
