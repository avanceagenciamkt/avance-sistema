"use client";

import { ArrowDownToLine, ArrowUpFromLine, Lock } from "lucide-react";
import { useActionState, useEffect, useState } from "react";
import { closeCashAction, movementAction, openCashAction, type CashFormState } from "@/app/actions/caixa";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { TextAreaField, TextField } from "@/ui/field";
import { Alert } from "@/ui/surface";

const moneyProps = { inputMode: "decimal" as const, placeholder: "0,00", autoComplete: "off" };

export function OpenCashForm({ suggestion }: { suggestion?: string }) {
  const [state, action, pending] = useActionState(openCashAction, undefined);
  return (
    <form action={action} className="flex flex-col gap-4 sm:max-w-sm">
      {state?.error ? <Alert tone="danger">{state.error}</Alert> : null}
      <TextField
        label="Troco inicial na gaveta (R$)"
        name="opening"
        required
        defaultValue={state?.values?.opening ?? suggestion}
        hint="Conte o dinheiro que está na gaveta agora. Pode ser 0."
        {...moneyProps}
      />
      <Button type="submit" disabled={pending}>
        {pending ? "Abrindo…" : "Abrir caixa"}
      </Button>
    </form>
  );
}

/** Fecha o diálogo quando a ação dá certo. */
function useCloseOnDone(state: CashFormState, close: () => void) {
  useEffect(() => {
    if (state?.done) close();
  }, [state, close]);
}

function MovementDialog({
  type,
  open,
  onClose,
}: {
  type: "suprimento" | "sangria";
  open: boolean;
  onClose: () => void;
}) {
  const [state, action, pending] = useActionState(movementAction, undefined);
  useCloseOnDone(state, onClose);
  const sangria = type === "sangria";
  return (
    <Dialog open={open} onClose={onClose} title={sangria ? "Sangria (retirar dinheiro)" : "Suprimento (colocar dinheiro)"}>
      <form action={action} className="flex flex-col gap-4">
        <input type="hidden" name="type" value={type} />
        <p className="text-text-2">
          {sangria
            ? "Use quando tirar dinheiro da gaveta: depósito, pagamento de fornecedor, retirada do dono."
            : "Use quando colocar dinheiro na gaveta que não veio de venda, como troco extra."}
        </p>
        {state?.error ? <Alert tone="danger">{state.error}</Alert> : null}
        <TextField label="Valor (R$)" name="amount" required defaultValue={state?.values?.amount} {...moneyProps} />
        <TextField
          label="Motivo"
          name="reason"
          required
          defaultValue={state?.values?.reason}
          minLength={3}
          maxLength={120}
          autoComplete="off"
          placeholder={sangria ? "Ex.: depósito no banco" : "Ex.: troco extra"}
        />
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? "Registrando…" : sangria ? "Registrar sangria" : "Registrar suprimento"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function CloseDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [state, action, pending] = useActionState(closeCashAction, undefined);
  return (
    <Dialog open={open} onClose={onClose} title="Fechar caixa">
      <form action={action} className="flex flex-col gap-4">
        <p className="text-text-2">
          Conte as notas e moedas da gaveta e informe o total. Vendas em Pix e cartão não entram nesta conta.
        </p>
        {state?.error ? <Alert tone="danger">{state.error}</Alert> : null}
        <TextField
          label="Dinheiro contado na gaveta (R$)"
          name="counted"
          required
          defaultValue={state?.values?.counted}
          {...moneyProps}
        />
        <TextAreaField
          label="Observação"
          name="notes"
          defaultValue={state?.values?.notes}
          maxLength={300}
          rows={2}
          hint="Opcional. Ex.: troco dado errado, nota rasgada."
        />
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? "Fechando…" : "Fechar caixa"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function CashActions() {
  const [dialog, setDialog] = useState<"suprimento" | "sangria" | "fechar" | null>(null);
  const close = () => setDialog(null);
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => setDialog("suprimento")}>
          <ArrowDownToLine aria-hidden className="size-[18px]" />
          Suprimento
        </Button>
        <Button variant="secondary" onClick={() => setDialog("sangria")}>
          <ArrowUpFromLine aria-hidden className="size-[18px]" />
          Sangria
        </Button>
        <Button onClick={() => setDialog("fechar")}>
          <Lock aria-hidden className="size-[18px]" />
          Fechar caixa
        </Button>
      </div>
      {/* Cada diálogo é montado de novo ao abrir, para não mostrar erro de uma tentativa anterior. */}
      {dialog === "suprimento" || dialog === "sangria" ? (
        <MovementDialog key={dialog} type={dialog} open onClose={close} />
      ) : null}
      {dialog === "fechar" ? <CloseDialog open onClose={close} /> : null}
    </>
  );
}
