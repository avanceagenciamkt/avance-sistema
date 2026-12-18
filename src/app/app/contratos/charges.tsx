"use client";

import { MessageCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CHARGE_LABEL } from "@/lib/agency-labels";
import { formatDate } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { whatsappLink } from "@/lib/phone";
import type { Charge } from "@/server/contracts";
import { Button, buttonClass } from "@/ui/button";
import { Alert, Badge } from "@/ui/surface";
import { ReceiveDialog } from "../projetos/[id]/project-detail";

/** Lista de mensalidades com recebimento e lembrete por WhatsApp. */
export function ChargeList({ charges, storeName, canReceive }: { charges: Charge[]; storeName: string; canReceive: boolean }) {
  const router = useRouter();
  const [receiving, setReceiving] = useState<Charge | null>(null);
  const [msg, setMsg] = useState<string>();

  if (!charges.length) {
    return <p className="px-5 pb-5 text-sm text-text-2">Nenhuma mensalidade neste mês.</p>;
  }
  return (
    <>
      {msg ? (
        <div className="px-5 pb-3">
          <Alert tone="success">{msg}</Alert>
        </div>
      ) : null}
      <ul className="divide-y divide-border border-t border-border">
        {charges.map((c) => {
          const rest = Math.max(c.priceCents - c.receivedCents, 0);
          const info = CHARGE_LABEL[c.status];
          const first = c.customerName.split(" ")[0];
          const reminder =
            c.status === "late"
              ? `Olá, ${first}! Aqui é da ${storeName}. Notamos que a mensalidade de ${formatBRL(rest)} com vencimento em ${formatDate(c.dueDate)} ainda está em aberto. Pode verificar para nós? Obrigado!`
              : `Olá, ${first}! Aqui é da ${storeName}. Passando para lembrar da mensalidade de ${formatBRL(rest)}, com vencimento em ${formatDate(c.dueDate)}. Obrigado!`;
          return (
            <li key={c.projectId} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
              <div className="min-w-48 flex-1">
                <p className="font-medium">{c.customerName}</p>
                <p className="text-sm text-text-2">
                  <Link href={`/app/projetos/${c.projectId}`} className="hover:underline">
                    {c.title}
                  </Link>
                </p>
              </div>
              <div className="text-sm">
                <span className="text-text-2">Vence </span>
                <span className="tabular font-medium">{formatDate(c.dueDate)}</span>
              </div>
              <Badge tone={info.tone}>{info.label}</Badge>
              <div className="tabular sm:w-28 sm:text-right">
                <p className="font-semibold">{formatBRL(c.priceCents)}</p>
                {c.receivedCents > 0 && rest > 0 ? <p className="text-xs text-text-2">falta {formatBRL(rest)}</p> : null}
              </div>
              <div className="flex gap-2">
                {rest > 0 && c.customerPhone ? (
                  <a
                    href={whatsappLink(c.customerPhone, reminder)}
                    target="_blank"
                    rel="noreferrer"
                    className={buttonClass("ghost", "sm")}
                    aria-label={`Lembrar ${c.customerName} pelo WhatsApp`}
                  >
                    <MessageCircle aria-hidden className="size-4" />
                    Lembrar
                  </a>
                ) : null}
                {rest > 0 && canReceive ? (
                  <Button size="sm" variant="secondary" onClick={() => setReceiving(c)}>
                    Receber
                  </Button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      {receiving ? (
        <ReceiveDialog
          projectId={receiving.projectId}
          suggested={Math.max(receiving.priceCents - receiving.receivedCents, 0)}
          onClose={() => setReceiving(null)}
          onDone={(m) => {
            setReceiving(null);
            setMsg(`${m} (${receiving.customerName})`);
            router.refresh();
          }}
        />
      ) : null}
    </>
  );
}
