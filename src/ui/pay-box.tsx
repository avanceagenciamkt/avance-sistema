"use client";

import { Check, Copy, MessageCircle } from "lucide-react";
import { useState } from "react";
import { whatsappLink } from "@/lib/phone";
import { Button, buttonClass } from "./button";

/** Chave Pix da AVANCE com botão de copiar e atalho para falar no WhatsApp. */
export function PayBox({
  pixKey,
  pixName,
  whatsapp,
  message,
}: {
  pixKey: string | null;
  pixName: string | null;
  whatsapp: string | null;
  message: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-4">
      {pixKey ? (
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-surface-2 px-4 py-3">
          <div className="min-w-0 flex-1 basis-48">
            <p className="text-sm text-text-2">Chave Pix{pixName ? ` de ${pixName}` : ""}</p>
            <p className="break-all font-medium">{pixKey}</p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={async () => {
              await navigator.clipboard.writeText(pixKey);
              setCopied(true);
            }}
          >
            {copied ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
            {copied ? "Copiada" : "Copiar"}
          </Button>
        </div>
      ) : null}
      {whatsapp ? (
        <div>
          <a href={whatsappLink(whatsapp, message)} target="_blank" rel="noreferrer" className={buttonClass("secondary")}>
            <MessageCircle aria-hidden className="size-[18px]" />
            {pixKey ? "Enviar comprovante" : "Falar com a AVANCE"}
          </a>
        </div>
      ) : pixKey ? (
        <p className="text-[15px] text-text-2">Depois de pagar, avise a AVANCE para confirmar.</p>
      ) : null}
    </div>
  );
}
