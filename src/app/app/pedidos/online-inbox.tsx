"use client";

import { MessageCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { setOrderStatusAction } from "@/app/actions/pedidos";
import { acceptOrderAction } from "@/app/actions/pedidos-online";
import { formatBRL } from "@/lib/money";
import { whatsappLink } from "@/lib/phone";
import { Button, buttonClass } from "@/ui/button";
import { playChime } from "@/ui/chime";
import { Alert, Badge, Card } from "@/ui/surface";

export type AwaitingOrder = {
  id: string;
  when: string;
  customerName: string;
  customerPhone: string | null;
  items: string;
  totalCents: number;
  /** "Retirada" ou o endereço da entrega. */
  where: string;
  notes: string | null;
};

const REFRESH_MS = 60_000;

/** Pedidos do link esperando resposta. Depois de responder, a linha fica para avisar o cliente. */
export function OnlineOrders({ items, storeName }: { items: AwaitingOrder[]; storeName: string }) {
  const router = useRouter();
  const [answered, setAnswered] = useState<Array<AwaitingOrder & { accepted: boolean }>>([]);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  // Pedido novo aparece sozinho, com a tela à vista. Escondida, não consulta nada.
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, REFRESH_MS);
    return () => clearInterval(t);
  }, [router]);

  // Chegou pedido desde a última atualização: toca a campainha, mesmo sem os avisos do aparelho ligados.
  const known = useRef<Set<string>>(undefined);
  useEffect(() => {
    if (known.current && items.some((i) => !known.current!.has(i.id))) playChime();
    known.current = new Set(items.map((i) => i.id));
  }, [items]);

  const waiting = items.filter((i) => !answered.some((a) => a.id === i.id));
  if (!waiting.length && !answered.length) return null;

  function answer(o: AwaitingOrder, accepted: boolean) {
    setError(undefined);
    start(async () => {
      const r = accepted ? await acceptOrderAction(o.id) : await setOrderStatusAction(o.id, "canceled");
      if (!r.ok) return setError(r.error);
      setAnswered((list) => [...list, { ...o, accepted }]);
    });
  }

  function message(o: AwaitingOrder, accepted: boolean) {
    const hi = `Olá, ${o.customerName.split(" ")[0]}!`;
    return accepted
      ? `${hi} Seu pedido na ${storeName} está confirmado: ${o.items}, para ${o.when}. Total: ${formatBRL(o.totalCents)}.`
      : `${hi} Não vamos conseguir atender o seu pedido na ${storeName} para ${o.when}. Quer combinar outro horário?`;
  }

  return (
    <Card flush className="mb-6">
      <div className="flex items-center justify-between gap-3 px-5 py-4">
        <h2 className="font-semibold">Pedidos pelo link</h2>
        {waiting.length ? <Badge tone="warning">{waiting.length} para responder</Badge> : null}
      </div>
      {error ? (
        <div className="px-5 pb-4">
          <Alert tone="danger">{error}</Alert>
        </div>
      ) : null}
      <ul className="divide-y divide-border border-t border-border">
        {waiting.map((o) => (
          <Row key={o.id} o={o}>
            <Button size="sm" disabled={pending} onClick={() => answer(o, true)}>
              Aceitar
            </Button>
            <Button size="sm" variant="danger" disabled={pending} onClick={() => answer(o, false)}>
              Recusar
            </Button>
          </Row>
        ))}
        {answered.map((o) => (
          <Row key={o.id} o={o} badge={<Badge tone={o.accepted ? "success" : "danger"}>{o.accepted ? "Aceito" : "Recusado"}</Badge>}>
            {o.customerPhone ? (
              <a
                href={whatsappLink(o.customerPhone, message(o, o.accepted))}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClass("secondary", "sm")}
              >
                <MessageCircle aria-hidden className="size-4" />
                Avisar
              </a>
            ) : null}
          </Row>
        ))}
      </ul>
    </Card>
  );
}

function Row({ o, badge, children }: { o: AwaitingOrder; badge?: ReactNode; children: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
      <div className="min-w-0 flex-1 basis-60">
        <p className="font-medium">
          {o.customerName} {badge}
        </p>
        <p>{o.items}</p>
        <p className="text-sm text-text-2">
          <span className="font-medium text-text">{o.when}</span> · {o.where} · <span className="tabular">{formatBRL(o.totalCents)}</span>
        </p>
        {o.notes ? <p className="whitespace-pre-line text-sm text-text-2">{o.notes}</p> : null}
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </li>
  );
}
