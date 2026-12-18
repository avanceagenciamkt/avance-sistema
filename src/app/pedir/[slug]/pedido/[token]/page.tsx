import { MessageCircle } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cancelOrderAction } from "@/app/actions/pedir";
import { formatLongDay, formatTime, localDay } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { whatsappLink } from "@/lib/phone";
import { db } from "@/server/db";
import type { Order } from "@/server/db/schema";
import { findOnlineOrder, findOrderStore } from "@/server/online-orders";
import { buttonClass, LinkButton } from "@/ui/button";
import { CancelOnline } from "@/ui/cancel-online";
import { PublicShell } from "@/ui/public-shell";
import { Alert, Card } from "@/ui/surface";

export const metadata: Metadata = { title: { absolute: "Seu pedido" }, robots: { index: false } };

type State = { tone: "info" | "success" | "warning"; title: string; text: string };

function stateOf(o: Order): State {
  if (o.awaitingApproval) {
    return { tone: "warning", title: "Pedido enviado", text: "Esperando a loja confirmar. Volte a esta página para ver a resposta." };
  }
  switch (o.status) {
    case "received":
      return { tone: "success", title: "Pedido confirmado", text: "Está tudo certo. Guarde esta página para acompanhar." };
    case "preparing":
      return { tone: "success", title: "Em preparo", text: "A loja já está preparando o seu pedido." };
    case "ready":
      return o.fulfillment === "pickup"
        ? { tone: "success", title: "Pronto para retirar", text: "Pode vir buscar o seu pedido." }
        : { tone: "success", title: "Pedido pronto", text: "Seu pedido está pronto e segue para a entrega." };
    case "done":
      return { tone: "info", title: "Pedido entregue", text: "Obrigado pela preferência!" };
    case "canceled":
      return { tone: "info", title: "Pedido cancelado", text: "Este pedido não vale mais. Você pode fazer outro quando quiser." };
  }
}

/** O pedido do cliente: confirmação logo após enviar e, depois, o lugar de acompanhar ou cancelar. */
export default async function MyOrderPage({ params }: PageProps<"/pedir/[slug]/pedido/[token]">) {
  const { slug, token } = await params;
  const store = await findOrderStore(db, slug);
  const row = store ? await findOnlineOrder(db, store.id, token) : null;
  if (!store || !row) notFound();

  const { order: o, items } = row;
  const state = stateOf(o);
  const closed = o.status === "done" || o.status === "canceled";
  const day = formatLongDay(localDay(o.scheduledFor));
  const time = formatTime(o.scheduledFor);

  return (
    <PublicShell store={store} label="Pedidos online">
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">{state.title}</h1>
      <div className="flex flex-col gap-4">
        <Alert tone={state.tone}>{state.text}</Alert>
        <Card>
          <p className="text-text-2">{o.fulfillment === "pickup" ? "Retirada na loja" : "Entrega"}</p>
          <p className="text-lg font-semibold">{day}</p>
          <p className="tabular text-3xl font-semibold text-accent">{time}</p>
          {o.address ? <p className="mt-2 text-text-2">{o.address}</p> : null}
          <ul className="mt-4 flex flex-col gap-1 border-t border-border pt-4">
            {items.map((i, n) => (
              <li key={n} className="flex justify-between gap-4">
                <span>
                  <span className="tabular">{i.quantity}×</span> {i.description}
                </span>
                <span className="tabular">{formatBRL(i.totalCents)}</span>
              </li>
            ))}
            {o.deliveryFeeCents ? (
              <li className="flex justify-between gap-4 text-text-2">
                <span>Taxa de entrega</span>
                <span className="tabular">{formatBRL(o.deliveryFeeCents)}</span>
              </li>
            ) : null}
          </ul>
          <p className="mt-3 flex justify-between gap-4 border-t border-border pt-3 font-semibold">
            <span>Total</span>
            <span className="tabular">{formatBRL(o.totalCents)}</span>
          </p>
          {closed ? null : (
            <p className="mt-1 text-sm text-text-2">{o.fulfillment === "pickup" ? "Pagamento na retirada." : "Pagamento na entrega."}</p>
          )}
        </Card>
        <div className="flex flex-wrap gap-2">
          {closed ? <LinkButton href={`/pedir/${store.settings.slug}`}>Fazer outro pedido</LinkButton> : null}
          {store.settings.contactPhone ? (
            <a
              href={whatsappLink(store.settings.contactPhone, `Olá! É sobre o meu pedido: ${day.toLowerCase()} às ${time}, total ${formatBRL(o.totalCents)}.`)}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClass("secondary")}
            >
              <MessageCircle aria-hidden className="size-[18px]" />
              Falar com a loja
            </a>
          ) : null}
        </div>
        {o.status === "received" ? (
          <CancelOnline
            label="Cancelar pedido"
            question="Cancelar mesmo? A loja deixa de preparar este pedido."
            action={cancelOrderAction.bind(null, store.settings.slug, token)}
          />
        ) : null}
      </div>
    </PublicShell>
  );
}
