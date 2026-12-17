"use client";

import { Undo2 } from "lucide-react";
import { useState, useTransition } from "react";
import { voidSaleAction } from "@/app/actions/balcao";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { TextField } from "@/ui/field";
import { Alert } from "@/ui/surface";

export function VoidSaleButton({ saleId, summary }: { saleId: string; summary: string }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  function submit(form: FormData) {
    setError(undefined);
    start(async () => {
      const r = await voidSaleAction(saleId, String(form.get("reason") ?? ""));
      if (!r.ok) return setError(r.error);
      setOpen(false);
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={() => (setError(undefined), setOpen(true))}
        aria-label={`Estornar venda: ${summary}`}
        title="Estornar"
        className="grid size-9 place-items-center rounded-md text-text-2 hover:bg-surface-2 hover:text-danger"
      >
        <Undo2 aria-hidden className="size-[18px]" />
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Estornar venda?">
        <form action={submit} className="flex flex-col gap-4">
          <p className="text-text-2">
            <span className="font-medium text-text">{summary}</span>
            <br />A venda sai do faturamento e o carimbo dela é tirado do cartão. Fica registrado quem estornou e por quê.
          </p>
          {error ? <Alert tone="danger">{error}</Alert> : null}
          <TextField label="Motivo" name="reason" required minLength={3} maxLength={200} autoComplete="off" placeholder="Ex.: lançada em dobro" />
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? "Estornando…" : "Estornar venda"}
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
