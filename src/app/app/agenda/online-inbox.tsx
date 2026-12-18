"use client";

import { MessageCircle } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { setAppointmentStatusAction } from "@/app/actions/agenda";
import { whatsappLink } from "@/lib/phone";
import { Button, buttonClass } from "@/ui/button";
import { Alert, Badge, Card } from "@/ui/surface";

export type OnlineItem = {
  id: string;
  day: string;
  when: string;
  customerName: string;
  customerPhone: string | null;
  detail: string;
  state: "awaiting" | "open" | "canceled";
};

/** O que os clientes marcaram pelo link: primeiro o que espera resposta, depois as novidades do último dia. */
export function OnlineInbox({ items, storeName }: { items: OnlineItem[]; storeName: string }) {
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const awaiting = items.filter((i) => i.state === "awaiting").length;

  // Continua aberta depois de responder, para avisar o cliente em seguida.
  const [open, setOpen] = useState(awaiting > 0);

  function answer(id: string, status: "confirmed" | "canceled") {
    setError(undefined);
    start(async () => {
      const r = await setAppointmentStatusAction(id, status);
      if (!r.ok) setError(r.error);
    });
  }

  function message(i: OnlineItem) {
    const hi = `Olá, ${i.customerName.split(" ")[0]}!`;
    return i.state === "canceled"
      ? `${hi} Seu horário na ${storeName} (${i.when}) foi cancelado. Quer marcar outro?`
      : `${hi} Seu horário na ${storeName} está confirmado: ${i.when}, ${i.detail}. Até lá!`;
  }

  return (
    <Card flush className="mb-6">
      <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary className="flex cursor-pointer items-center justify-between gap-3 px-5 py-4 font-semibold">
          Pelo link de agendamento
          {awaiting ? (
            <span className="shrink-0">
              <Badge tone="warning">{awaiting} para responder</Badge>
            </span>
          ) : (
            <Badge>{items.length === 1 ? "1 novidade" : `${items.length} novidades`}</Badge>
          )}
        </summary>
        {error ? (
          <div className="px-5 pb-4">
            <Alert tone="danger">{error}</Alert>
          </div>
        ) : null}
        <ul className="divide-y divide-border border-t border-border">
          {items.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
              <div className="min-w-0 flex-1 basis-56">
                <p className="font-medium">
                  {i.customerName}{" "}
                  {i.state === "canceled" ? <Badge tone="danger">Cancelado</Badge> : null}
                </p>
                <p className="text-sm text-text-2">
                  <Link href={`/app/agenda?dia=${i.day}`} className="font-medium text-text underline-offset-2 hover:underline">
                    {i.when}
                  </Link>{" "}
                  · {i.detail}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {i.state === "awaiting" ? (
                  <>
                    <Button size="sm" disabled={pending} onClick={() => answer(i.id, "confirmed")}>
                      Aprovar
                    </Button>
                    <Button size="sm" variant="danger" disabled={pending} onClick={() => answer(i.id, "canceled")}>
                      Recusar
                    </Button>
                  </>
                ) : i.customerPhone ? (
                  <a
                    href={whatsappLink(i.customerPhone, message(i))}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={buttonClass("secondary", "sm")}
                  >
                    <MessageCircle aria-hidden className="size-4" />
                    Avisar
                  </a>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </details>
    </Card>
  );
}
