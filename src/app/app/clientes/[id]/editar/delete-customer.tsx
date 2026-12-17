"use client";

import { Trash2 } from "lucide-react";
import { useActionState, useState } from "react";
import { deleteCustomerAction } from "@/app/actions/clientes";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { TextField } from "@/ui/field";
import { Alert } from "@/ui/surface";

export function DeleteCustomer({ id, name }: { id: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(deleteCustomerAction, undefined);
  return (
    <>
      <Button variant="danger" onClick={() => setOpen(true)}>
        <Trash2 aria-hidden className="size-[18px]" />
        Excluir cliente
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`Excluir ${name}?`}>
        <form action={action} className="flex flex-col gap-4">
          <input type="hidden" name="id" value={id} />
          <p className="text-text-2">
            Os dados pessoais e os carimbos deste cliente serão apagados de vez. As vendas ficam no faturamento.
          </p>
          {state?.error ? <Alert tone="danger">{state.error}</Alert> : null}
          <TextField label="Para confirmar, digite EXCLUIR" name="confirm" autoComplete="off" required />
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? "Excluindo…" : "Excluir de vez"}
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
