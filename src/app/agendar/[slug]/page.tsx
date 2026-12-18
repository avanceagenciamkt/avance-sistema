import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { bookingMenu, findBookingStore } from "@/server/booking";
import { db } from "@/server/db";
import { PublicShell } from "@/ui/public-shell";
import { Card, EmptyState } from "@/ui/surface";
import { BookingFlow } from "./booking-flow";

export async function generateMetadata({ params }: PageProps<"/agendar/[slug]">): Promise<Metadata> {
  const store = await findBookingStore(db, (await params).slug);
  if (!store) return { title: "Agendamento", robots: { index: false } };
  return { title: { absolute: `Agende seu horário · ${store.name}` }, description: `Escolha o serviço e o horário na ${store.name}.` };
}

export default async function BookingPage({ params }: PageProps<"/agendar/[slug]">) {
  const { slug } = await params;
  const store = await findBookingStore(db, slug);
  if (!store) notFound();
  const menu = await bookingMenu(db, store.id);

  return (
    <PublicShell store={store} label="Agendamento online">
      {menu.services.length && (menu.professionals.length || !menu.hasTeam) ? (
        <BookingFlow
          slug={store.settings.slug}
          services={menu.services}
          professionals={menu.professionals}
          autoConfirm={store.settings.autoConfirm}
        />
      ) : (
        <Card>
          <EmptyState title="Sem horários pela internet no momento">Fale direto com a loja para marcar.</EmptyState>
        </Card>
      )}
    </PublicShell>
  );
}
