"use client";

import { useState, useTransition, type FormEvent } from "react";
import type { Result } from "@/app/actions/agencia";
import { registerPaymentAction, savePlanAction, setStoreStatusAction, voidPaymentAction } from "@/app/actions/lojas";
import { PLAN_LABEL, PLANS, type Plan } from "@/lib/billing";
import { centsToInput } from "@/lib/money";
import { PAYMENT_OPTIONS } from "@/lib/payments";
import type { PaymentMethod } from "@/server/db/schema";
import type { PlanInput } from "@/server/platform";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { SelectField, TextAreaField, TextField } from "@/ui/field";
import { Alert } from "@/ui/surface";

function useSubmit() {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const run = <T,>(fn: () => Promise<Result<T>>, done?: (data: T) => void) => {
    setError(undefined);
    start(async () => {
      const r = await fn().catch(() => null);
      if (!r) return setError("Sem conexão. Atualize a página e confira antes de repetir.");
      if (!r.ok) return setError(r.error);
      done?.(r.data);
    });
  };
  return { pending, error, run };
}

export function PlanForm({ storeId, initial }: { storeId: string; initial: PlanInput }) {
  const [v, setV] = useState(initial);
  const [saved, setSaved] = useState(false);
  const { pending, error, run } = useSubmit();
  const set = (patch: Partial<PlanInput>) => {
    setSaved(false);
    setV((x) => ({ ...x, ...patch }));
  };
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => savePlanAction(storeId, v),
          () => setSaved(true),
        );
      }}
    >
      <SelectField
        label="Tipo"
        value={v.plan}
        onChange={(e) => set({ plan: e.target.value as Plan })}
        options={PLANS.map((p) => ({ value: p, label: PLAN_LABEL[p] }))}
        hint={v.plan === "courtesy" ? "Usa sem pagar e sem data para acabar." : undefined}
      />
      {v.plan !== "courtesy" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {v.plan === "monthly" ? (
            <TextField
              label="Valor por mês (R$)"
              inputMode="decimal"
              placeholder="79,90"
              value={v.price}
              onChange={(e) => set({ price: e.target.value })}
            />
          ) : null}
          <TextField
            label={v.plan === "trial" ? "Teste até" : "Próximo vencimento"}
            type="date"
            value={v.dueOn}
            onChange={(e) => set({ dueOn: e.target.value })}
          />
        </div>
      ) : null}
      <TextField
        label="WhatsApp do dono (opcional)"
        type="tel"
        placeholder="(11) 90000-0000"
        autoComplete="off"
        value={v.contactPhone}
        onChange={(e) => set({ contactPhone: e.target.value })}
      />
      <TextAreaField
        label="Anotação (só a AVANCE vê)"
        rows={2}
        maxLength={500}
        value={v.note}
        onChange={(e) => set({ note: e.target.value })}
      />
      {error ? <Alert tone="danger">{error}</Alert> : saved ? <Alert tone="success">Plano salvo.</Alert> : null}
      <div>
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Salvando…" : "Salvar plano"}
        </Button>
      </div>
    </form>
  );
}

const MONTHS = Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: i ? `${i + 1} meses` : "1 mês" }));

export function PaymentForm({
  storeId,
  priceCents,
  dueOn,
  today,
  dueText,
}: {
  storeId: string;
  priceCents: number;
  dueOn: string;
  today: string;
  dueText: string;
}) {
  const [months, setMonths] = useState(1);
  const [amount, setAmount] = useState(centsToInput(priceCents));
  const [paidOn, setPaidOn] = useState(today);
  const [method, setMethod] = useState<PaymentMethod>("pix");
  const { pending, error, run } = useSubmit();

  function submit(e: FormEvent) {
    e.preventDefault();
    run(() => registerPaymentAction(storeId, { amount, months, paidOn, method, expectedDueOn: dueOn }));
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <p className={dueOn < today ? "font-medium text-danger" : "font-medium"}>{dueText}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="Paga quantos meses"
          value={String(months)}
          onChange={(e) => {
            const n = Number(e.target.value);
            setMonths(n);
            setAmount(centsToInput(priceCents * n));
          }}
          options={MONTHS}
        />
        <TextField label="Valor recebido (R$)" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <TextField label="Dia do pagamento" type="date" max={today} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
        <SelectField label="Forma" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)} options={PAYMENT_OPTIONS} />
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Registrando…" : "Registrar pagamento"}
        </Button>
      </div>
    </form>
  );
}

export function VoidButton({ storeId, paymentId, text }: { storeId: string; paymentId: string; text: string }) {
  const [open, setOpen] = useState(false);
  const { pending, error, run } = useSubmit();
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        Desfazer
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Desfazer pagamento?">
        <div className="flex flex-col gap-4">
          <p className="text-[15px] text-text-2">
            {text}. O vencimento volta para a data anterior. Se a loja foi reativada por este pagamento, ela continua ativa.
          </p>
          {error ? <Alert tone="danger">{error}</Alert> : null}
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Voltar
            </Button>
            <Button
              variant="danger"
              disabled={pending}
              onClick={() =>
                run(
                  () => voidPaymentAction(storeId, paymentId),
                  () => setOpen(false),
                )
              }
            >
              Desfazer pagamento
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}

export function StatusButton({ storeId, storeName, status }: { storeId: string; storeName: string; status: "active" | "suspended" }) {
  const [open, setOpen] = useState(false);
  const { pending, error, run } = useSubmit();
  const save = (s: "active" | "suspended") =>
    run(
      () => setStoreStatusAction(storeId, s),
      () => setOpen(false),
    );
  if (status === "suspended") {
    return (
      <div className="flex flex-col items-start gap-3">
        <Button disabled={pending} onClick={() => save("active")}>
          Reativar loja
        </Button>
        {error ? <Alert tone="danger">{error}</Alert> : null}
      </div>
    );
  }
  return (
    <>
      <Button variant="danger" onClick={() => setOpen(true)}>
        Suspender loja
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`Suspender ${storeName}?`}>
        <div className="flex flex-col gap-4">
          <p className="text-[15px] text-text-2">
            Ninguém da loja consegue entrar, e os clientes dela não conseguem agendar nem pedir pelo link. Os dados ficam guardados, e você
            pode reativar quando quiser.
          </p>
          {error ? <Alert tone="danger">{error}</Alert> : null}
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Voltar
            </Button>
            <Button variant="destructive" disabled={pending} onClick={() => save("suspended")}>
              Suspender loja
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
