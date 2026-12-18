import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { localDay } from "@/lib/dates";
import { db } from "@/server/db";
import { findOrderStore, orderMenu, orderTimes } from "@/server/online-orders";
import { PublicShell } from "@/ui/public-shell";
import { Card, EmptyState } from "@/ui/surface";
import { OrderFlow } from "./order-flow";

export async function generateMetadata({ params }: PageProps<"/pedir/[slug]">): Promise<Metadata> {
  const store = await findOrderStore(db, (await params).slug);
  if (!store) return { title: "Pedidos", robots: { index: false } };
  return { title: { absolute: `Faça seu pedido · ${store.name}` }, description: `Veja o cardápio e peça na ${store.name}.` };
}

export default async function OrderPage({ params }: PageProps<"/pedir/[slug]">) {
  const { slug } = await params;
  const store = await findOrderStore(db, slug);
  if (!store) notFound();
  const [menu, days] = await Promise.all([orderMenu(db, store.id), orderTimes(db, store)]);
  const { settings } = store;

  return (
    <PublicShell store={store} label="Pedidos online">
      {menu.length && days.some((d) => d.times.length) ? (
        <OrderFlow
          slug={settings.slug}
          today={localDay()}
          menu={menu}
          initialDays={days}
          pickup={settings.pickup}
          delivery={settings.delivery}
          deliveryFeeCents={settings.deliveryFeeCents}
          deliveryArea={settings.deliveryArea}
          minOrderCents={settings.minOrderCents}
          autoConfirm={settings.autoConfirm}
        />
      ) : (
        <Card>
          <EmptyState title="Sem pedidos pela internet no momento">Fale direto com a loja para pedir.</EmptyState>
        </Card>
      )}
    </PublicShell>
  );
}
