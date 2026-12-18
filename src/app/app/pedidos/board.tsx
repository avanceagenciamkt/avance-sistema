"use client";

import { Bike, MessageCircle, ShoppingBag, Stamp } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { completeOrderAction, setOrderStatusAction } from "@/app/actions/pedidos";
import { acceptOrderAction } from "@/app/actions/pedidos-online";
import { cn } from "@/lib/cn";
import { formatBRL } from "@/lib/money";
import { whatsappLink } from "@/lib/phone";
import type { OrderStatus, PaymentMethod } from "@/server/db/schema";
import { Button, buttonClass } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { CheckboxField } from "@/ui/field";
import { Alert, Badge } from "@/ui/surface";
import { PaymentPicker } from "../cart";

export type OrderCard = {
  id: string;
  customerId: string;
  customerName: string;
  customerPhone: string | null;
  time: string;
  fulfillment: "pickup" | "delivery";
  address: string | null;
  deliveryFeeCents: number;
  totalCents: number;
  status: OrderStatus;
  notes: string | null;
  /** Feito pelo cliente no link da loja. */
  online: boolean;
  /** Do link, esperando a loja aceitar. */
  awaiting: boolean;
  items: Array<{ description: string; quantity: number }>;
};

type Loyalty = { enabled: boolean; total: number; reward: string };

const COLUMNS: Array<{ status: OrderStatus; title: string }> = [
  { status: "received", title: "Recebidos" },
  { status: "preparing", title: "Em preparo" },
  { status: "ready", title: "Prontos" },
  { status: "done", title: "Entregues" },
];

const ADVANCE: Partial<Record<OrderStatus, { to: "preparing" | "ready"; label: string }>> = {
  received: { to: "preparing", label: "Começar preparo" },
  preparing: { to: "ready", label: "Marcar como pronto" },
};

export function OrdersBoard({
  orders,
  storeName,
  loyalty,
  canSell,
}: {
  orders: OrderCard[];
  storeName: string;
  loyalty: Loyalty;
  canSell: boolean;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const selected = orders.find((o) => o.id === selectedId) ?? null;
  const canceled = orders.filter((o) => o.status === "canceled").length;

  function accept(o: OrderCard) {
    setError(undefined);
    start(async () => {
      const r = await acceptOrderAction(o.id);
      if (!r.ok) return setError(r.error);
      setNotice(`Pedido de ${o.customerName} aceito.`);
    });
  }

  function advance(o: OrderCard) {
    const step = ADVANCE[o.status];
    if (!step) return;
    setError(undefined);
    setNotice(undefined);
    start(async () => {
      const r = await setOrderStatusAction(o.id, step.to);
      if (!r.ok) setError(r.error);
    });
  }

  return (
    <>
      <div className="mb-4 flex flex-col gap-3" aria-live="polite">
        {notice ? <Alert tone="success">{notice}</Alert> : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
      </div>

      {orders.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border-strong px-6 py-12 text-center">
          <p className="font-medium">Nenhum pedido para este dia</p>
          <p className="mt-1 text-sm text-text-2">Toque em Novo pedido para registrar uma encomenda.</p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {COLUMNS.map((col) => {
            const list = orders.filter((o) => o.status === col.status);
            return (
              <section key={col.status} aria-labelledby={`col-${col.status}`} className="flex flex-col gap-3">
                <h2 id={`col-${col.status}`} className="flex items-center gap-2 text-sm font-semibold text-text-2">
                  {col.title}
                  <span className="tabular rounded-full bg-surface-2 px-2 py-0.5 text-xs">{list.length}</span>
                </h2>
                {list.map((o) => (
                  <article
                    key={o.id}
                    className={cn(
                      "rounded-lg border border-border bg-surface p-4 shadow-card",
                      o.status === "done" && "opacity-70",
                    )}
                  >
                    <button type="button" onClick={() => setSelectedId(o.id)} className="block w-full text-left">
                      <div className="flex items-start justify-between gap-2">
                        <span className="tabular text-lg font-semibold">{o.time}</span>
                        <Badge tone={o.fulfillment === "delivery" ? "warning" : "info"}>
                          {o.fulfillment === "delivery" ? "Entrega" : "Retirada"}
                        </Badge>
                      </div>
                      <p className="mt-1 truncate font-medium">{o.customerName}</p>
                      {o.awaiting ? (
                        <p className="mt-1">
                          <Badge tone="warning">A aceitar</Badge>
                        </p>
                      ) : null}
                      <ul className="mt-2 text-sm text-text-2">
                        {o.items.map((i, n) => (
                          <li key={n} className="truncate">
                            <span className="tabular">{i.quantity}×</span> {i.description}
                          </li>
                        ))}
                      </ul>
                      <p className="tabular mt-2 text-sm font-medium">{formatBRL(o.totalCents)}</p>
                    </button>
                    {o.awaiting ? (
                      <Button size="sm" className="mt-3 w-full" disabled={pending} onClick={() => accept(o)}>
                        Aceitar pedido
                      </Button>
                    ) : ADVANCE[o.status] ? (
                      <Button variant="secondary" size="sm" className="mt-3 w-full" disabled={pending} onClick={() => advance(o)}>
                        {ADVANCE[o.status]!.label}
                      </Button>
                    ) : o.status === "ready" && canSell ? (
                      <Button size="sm" className="mt-3 w-full" onClick={() => setSelectedId(o.id)}>
                        {o.fulfillment === "delivery" ? "Entregar e receber" : "Retirado: receber"}
                      </Button>
                    ) : null}
                  </article>
                ))}
              </section>
            );
          })}
        </div>
      )}
      {canceled ? <p className="mt-4 text-sm text-text-2">{canceled} cancelado(s) neste dia.</p> : null}

      {selected ? (
        <OrderDetails
          key={selected.id}
          order={selected}
          storeName={storeName}
          loyalty={loyalty}
          canSell={canSell}
          onClose={() => setSelectedId(null)}
          onDone={(msg) => {
            setSelectedId(null);
            setNotice(msg);
          }}
        />
      ) : null}
    </>
  );
}

function OrderDetails({
  order: o,
  storeName,
  loyalty,
  canSell,
  onClose,
  onDone,
}: {
  order: OrderCard;
  storeName: string;
  loyalty: Loyalty;
  canSell: boolean;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [mode, setMode] = useState<"view" | "complete" | "cancel">("view");
  const [payment, setPayment] = useState<PaymentMethod | null>(null);
  const [giveStamp, setGiveStamp] = useState(true);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const active = o.status === "received" || o.status === "preparing" || o.status === "ready";

  function complete() {
    setError(undefined);
    if (!payment) return setError("Escolha a forma de pagamento.");
    start(async () => {
      const r = await completeOrderAction(o.id, { paymentMethod: payment, giveStamp: loyalty.enabled && giveStamp });
      if (!r.ok) return setError(r.error);
      let msg = `Pedido de ${o.customerName} entregue: ${formatBRL(r.data.totalCents)}.`;
      if (r.data.stamped) msg += ` Carimbo ${r.data.stamps} de ${loyalty.total}.`;
      if (r.data.cardComplete) msg += ` Cartão completo: ${loyalty.reward}!`;
      onDone(msg);
    });
  }

  function cancel() {
    setError(undefined);
    start(async () => {
      const r = await setOrderStatusAction(o.id, "canceled");
      if (!r.ok) return setError(r.error);
      onDone(`Pedido de ${o.customerName} cancelado.`);
    });
  }

  const first = o.customerName.split(" ")[0];
  const readyMessage =
    o.fulfillment === "delivery"
      ? `Olá, ${first}! Seu pedido da ${storeName} saiu para entrega. Total: ${formatBRL(o.totalCents)}.`
      : `Olá, ${first}! Seu pedido da ${storeName} está pronto para retirada. Total: ${formatBRL(o.totalCents)}.`;

  return (
    <Dialog open onClose={onClose} title={`${o.time} · ${o.customerName}`}>
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-2 text-[15px]">
          {o.fulfillment === "delivery" ? (
            <Bike aria-hidden className="size-4 text-text-2" />
          ) : (
            <ShoppingBag aria-hidden className="size-4 text-text-2" />
          )}
          {o.fulfillment === "delivery" ? `Entrega: ${o.address}` : "Retirada na loja"}
        </div>
        {o.online ? <p className="text-sm text-text-2">Pedido feito pelo cliente no link.</p> : null}
        <ul className="flex flex-col gap-1 border-y border-border py-3 text-[15px]">
          {o.items.map((i, n) => (
            <li key={n}>
              <span className="tabular">{i.quantity}×</span> {i.description}
            </li>
          ))}
          {o.deliveryFeeCents ? (
            <li className="text-text-2">
              Taxa de entrega · <span className="tabular">{formatBRL(o.deliveryFeeCents)}</span>
            </li>
          ) : null}
        </ul>
        <div className="flex items-baseline justify-between">
          <span className="text-text-2">Total</span>
          <span className="tabular text-xl font-semibold">{formatBRL(o.totalCents)}</span>
        </div>
        {o.notes ? <p className="whitespace-pre-line rounded-md bg-surface-2 px-3 py-2 text-sm">{o.notes}</p> : null}
        <Link href={`/app/clientes/${o.customerId}`} className="text-sm font-medium text-accent hover:underline">
          Ver ficha do cliente
        </Link>

        {error ? <Alert tone="danger">{error}</Alert> : null}

        {mode === "complete" ? (
          <div className="flex flex-col gap-4 border-t border-border pt-4">
            <PaymentPicker value={payment} onChange={setPayment} name={`pay-${o.id}`} />
            {loyalty.enabled ? (
              <CheckboxField
                checked={giveStamp}
                onChange={(e) => setGiveStamp(e.target.checked)}
                label={
                  <span className="inline-flex items-center gap-1.5">
                    <Stamp aria-hidden className="size-4 text-accent" />
                    Dar carimbo
                  </span>
                }
              />
            ) : null}
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setMode("view")}>
                Voltar
              </Button>
              <Button onClick={complete} disabled={pending}>
                {pending ? "Registrando…" : `Receber ${formatBRL(o.totalCents)}`}
              </Button>
            </div>
          </div>
        ) : mode === "cancel" ? (
          <div className="flex flex-col gap-3 border-t border-border pt-4">
            <p>Cancelar o pedido de {o.customerName}? Ele sai do quadro e não entra no faturamento.</p>
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setMode("view")}>
                Voltar
              </Button>
              <Button variant="destructive" onClick={cancel} disabled={pending}>
                Cancelar pedido
              </Button>
            </div>
          </div>
        ) : active ? (
          <div className="flex flex-wrap gap-2 border-t border-border pt-4">
            {canSell ? (
              <Button onClick={() => setMode("complete")}>
                {o.fulfillment === "delivery" ? "Entregar e receber" : "Retirado: receber"}
              </Button>
            ) : null}
            {o.customerPhone && o.status === "ready" ? (
              <a
                href={whatsappLink(o.customerPhone, readyMessage)}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClass("secondary")}
              >
                <MessageCircle aria-hidden className="size-[18px]" />
                Avisar pelo WhatsApp
              </a>
            ) : null}
            <Button variant="ghost" className="text-danger hover:text-danger" onClick={() => setMode("cancel")}>
              Cancelar pedido
            </Button>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}
