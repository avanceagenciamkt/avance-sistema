import { CalendarPlus, MessageCircle } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cancelBookingAction } from "@/app/actions/agendar";
import { formatLongDay, formatTime, localDay } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { whatsappLink } from "@/lib/phone";
import { findBookingStore, findOnlineBooking } from "@/server/booking";
import { db } from "@/server/db";
import { buttonClass, LinkButton } from "@/ui/button";
import { CancelOnline } from "@/ui/cancel-online";
import { PublicShell } from "@/ui/public-shell";
import { Alert, Card } from "@/ui/surface";

export const metadata: Metadata = { title: { absolute: "Seu horário" }, robots: { index: false } };

/** O horário do cliente: confirmação logo após marcar e, depois, o lugar de conferir ou cancelar. */
export default async function MyBookingPage({ params }: PageProps<"/agendar/[slug]/horario/[token]">) {
  const { slug, token } = await params;
  const store = await findBookingStore(db, slug);
  const row = store ? await findOnlineBooking(db, store.id, token) : null;
  if (!store || !row) notFound();

  const a = row.appointment;
  const now = new Date();
  const day = formatLongDay(localDay(a.startsAt));
  const time = formatTime(a.startsAt);
  const open = (a.status === "scheduled" || a.status === "confirmed") && a.startsAt > now;
  const state = open
    ? a.awaitingApproval
      ? { tone: "warning" as const, title: "Pedido enviado", text: "O horário está reservado para você até a loja responder. Volte a esta página para ver a resposta." }
      : { tone: "success" as const, title: a.status === "confirmed" ? "Horário confirmado" : "Horário marcado", text: "Está tudo certo. Guarde esta página para conferir ou cancelar." }
    : a.status === "canceled"
      ? { tone: "info" as const, title: "Horário cancelado", text: "Este horário não vale mais. Você pode marcar outro quando quiser." }
      : { tone: "info" as const, title: "Horário encerrado", text: "Este horário já passou." };

  const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const calendar = `https://calendar.google.com/calendar/render?${new URLSearchParams({
    action: "TEMPLATE",
    text: `${a.serviceName} na ${store.name}`,
    dates: `${stamp(a.startsAt)}/${stamp(a.endsAt)}`,
  })}`;

  return (
    <PublicShell store={store} label="Agendamento online">
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">{state.title}</h1>
      <div className="flex flex-col gap-4">
        <Alert tone={state.tone}>{state.text}</Alert>
        <Card>
          <p className="text-lg font-semibold">{day}</p>
          <p className="tabular text-3xl font-semibold text-accent">{time}</p>
          <dl className="mt-4 grid grid-cols-[110px_1fr] gap-y-1.5">
            <dt className="text-text-2">Serviço</dt>
            <dd>{a.serviceName}</dd>
            {row.professionalName ? (
              <>
                <dt className="text-text-2">Com</dt>
                <dd>{row.professionalName}</dd>
              </>
            ) : null}
            <dt className="text-text-2">Valor</dt>
            <dd>{formatBRL(a.priceCents)}, pago na loja</dd>
          </dl>
        </Card>
        <div className="flex flex-wrap gap-2">
          {open ? (
            <a href={calendar} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary")}>
              <CalendarPlus aria-hidden className="size-[18px]" />
              Pôr no Google Agenda
            </a>
          ) : (
            <LinkButton href={`/agendar/${store.settings.slug}`}>Marcar outro horário</LinkButton>
          )}
          {store.settings.contactPhone ? (
            <a
              href={whatsappLink(store.settings.contactPhone, `Olá! É sobre o meu horário: ${day.toLowerCase()} às ${time}, ${a.serviceName}.`)}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClass("secondary")}
            >
              <MessageCircle aria-hidden className="size-[18px]" />
              Falar com a loja
            </a>
          ) : null}
        </div>
        {open ? (
          <CancelOnline
            label="Cancelar horário"
            question="Cancelar mesmo? O horário fica livre para outra pessoa."
            action={cancelBookingAction.bind(null, store.settings.slug, token)}
          />
        ) : null}
      </div>
    </PublicShell>
  );
}
