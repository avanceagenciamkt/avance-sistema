"use client";

import { Gift } from "lucide-react";
import { useState, useTransition } from "react";
import { redeemRewardAction } from "@/app/actions/balcao";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Alert } from "@/ui/surface";

/** Resgate do brinde, sempre com confirmação: tira os carimbos do cartão. */
export function RedeemButton({
  customerId,
  reward,
  onDone,
}: {
  customerId: string;
  reward: string;
  onDone?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  function confirm() {
    start(async () => {
      const r = await redeemRewardAction(customerId);
      if (!r.ok) return setError(r.error);
      setOpen(false);
      onDone?.();
    });
  }

  return (
    <>
      <Button onClick={() => (setError(undefined), setOpen(true))}>
        <Gift aria-hidden className="size-[18px]" />
        Entregar brinde
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Entregar o brinde?">
        <div className="flex flex-col gap-4">
          <p className="text-text-2">
            Brinde: <strong className="text-text">{reward}</strong>. O cartão volta a zero e o resgate fica registrado
            com o seu nome.
          </p>
          {error ? <Alert tone="danger">{error}</Alert> : null}
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={confirm} disabled={pending}>
              {pending ? "Registrando…" : "Confirmar entrega"}
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
