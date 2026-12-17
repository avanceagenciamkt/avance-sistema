"use client";

import { Check } from "lucide-react";
import { useActionState, useEffect, useRef, useState } from "react";
import {
  saveLoyaltyAction,
  saveProfessionalAction,
  saveServiceAction,
  type SettingsFormState,
} from "@/app/actions/ajustes";
import { cn } from "@/lib/cn";
import { Button } from "@/ui/button";
import { CheckboxField, TextField } from "@/ui/field";
import { Alert } from "@/ui/surface";

/** Mostra "Salvo" por alguns segundos depois de cada gravação. */
function useSaved(state: SettingsFormState) {
  const [show, setShow] = useState(false);
  const last = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (state?.saved && state.saved !== last.current) {
      last.current = state.saved;
      setShow(true);
      const t = setTimeout(() => setShow(false), 2500);
      return () => clearTimeout(t);
    }
  }, [state]);
  return show;
}

function Saved({ show }: { show: boolean }) {
  return (
    <span role="status" className={cn("inline-flex items-center gap-1 text-sm text-success", !show && "invisible")}>
      <Check aria-hidden className="size-4" /> Salvo
    </span>
  );
}

export function LoyaltyForm({ enabled, total, reward }: { enabled: boolean; total: number; reward: string }) {
  const [state, action, pending] = useActionState(saveLoyaltyAction, undefined);
  const saved = useSaved(state);
  return (
    <form action={action} className="flex flex-col gap-4">
      {state?.error ? <Alert tone="danger">{state.error}</Alert> : null}
      <CheckboxField
        name="enabled"
        defaultChecked={state?.values ? state.values.enabled === "on" : enabled}
        label="Usar cartão fidelidade nesta loja"
      />
      <div className="grid gap-4 sm:grid-cols-[200px_1fr]">
        <TextField
          label="Carimbos para completar"
          name="total"
          type="number"
          min={3}
          max={30}
          required
          defaultValue={state?.values?.total ?? total}
        />
        <TextField
          label="Brinde"
          name="reward"
          required
          maxLength={80}
          defaultValue={state?.values?.reward ?? reward}
          placeholder="Ex.: 1 corte grátis"
        />
      </div>
      <p className="text-sm text-text-2">
        Se diminuir a quantidade, clientes que já passaram do novo total ficam com o cartão completo.
      </p>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : "Salvar cartão"}
        </Button>
        <Saved show={saved} />
      </div>
    </form>
  );
}

export function ProfessionalRow({
  initial,
}: {
  initial?: { id: string; name: string; active: boolean; commissionPercent: number };
}) {
  const [state, action, pending] = useActionState(saveProfessionalAction, undefined);
  const saved = useSaved(state);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!initial && state?.saved) formRef.current?.reset();
  }, [state, initial]);
  return (
    <form
      ref={formRef}
      action={action}
      className={cn("grid items-end gap-3 sm:grid-cols-[1fr_120px_auto]", initial && !initial.active && "opacity-60")}
    >
      {initial ? <input type="hidden" name="id" value={initial.id} /> : null}
      <TextField
        label="Nome"
        name="name"
        required
        maxLength={40}
        autoComplete="off"
        defaultValue={state?.values?.name ?? initial?.name}
      />
      <TextField
        label="Comissão (%)"
        name="commissionPercent"
        type="number"
        min={0}
        max={100}
        step={1}
        inputMode="numeric"
        defaultValue={state?.values?.commissionPercent ?? String(initial?.commissionPercent ?? 0)}
      />
      <div className="flex h-11 items-center gap-3">
        {initial ? <CheckboxField name="active" defaultChecked={initial.active} label="Ativo" /> : null}
        <Button type="submit" variant={initial ? "secondary" : "primary"} disabled={pending}>
          {pending ? "…" : initial ? "Salvar" : "Adicionar"}
        </Button>
        <Saved show={saved} />
      </div>
      {state?.error ? (
        <div className="sm:col-span-full">
          <Alert tone="danger">{state.error}</Alert>
        </div>
      ) : null}
    </form>
  );
}

type ServiceInitial ={ id: string; name: string; price: string; durationMin: string; active: boolean };

export function ServiceRow({ initial, showDuration }: { initial?: ServiceInitial; showDuration: boolean }) {
  const [state, action, pending] = useActionState(saveServiceAction, undefined);
  const saved = useSaved(state);
  const formRef = useRef<HTMLFormElement>(null);

  // Depois de adicionar um novo, limpa o formulário para o próximo.
  useEffect(() => {
    if (!initial && state?.saved) formRef.current?.reset();
  }, [state, initial]);

  return (
    <form
      ref={formRef}
      action={action}
      className={cn(
        "grid items-end gap-3",
        showDuration ? "sm:grid-cols-[1fr_120px_110px_auto]" : "sm:grid-cols-[1fr_120px_auto]",
        initial && !initial.active && "opacity-60",
      )}
    >
      {initial ? <input type="hidden" name="id" value={initial.id} /> : null}
      <TextField label="Nome" name="name" required maxLength={60} defaultValue={state?.values?.name ?? initial?.name} autoComplete="off" />
      <TextField
        label="Preço (R$)"
        name="price"
        required
        inputMode="decimal"
        defaultValue={state?.values?.price ?? initial?.price}
        placeholder="0,00"
        autoComplete="off"
      />
      {showDuration ? (
        <TextField
          label="Minutos"
          name="durationMin"
          type="number"
          min={5}
          max={600}
          step={5}
          defaultValue={state?.values?.durationMin ?? initial?.durationMin}
        />
      ) : null}
      <div className="flex h-11 items-center gap-3">
        {initial ? <CheckboxField name="active" defaultChecked={initial.active} label="Ativo" /> : null}
        <Button type="submit" variant={initial ? "secondary" : "primary"} disabled={pending}>
          {pending ? "…" : initial ? "Salvar" : "Adicionar"}
        </Button>
        <Saved show={saved} />
      </div>
      {state?.error ? (
        <div className="sm:col-span-full">
          <Alert tone="danger">{state.error}</Alert>
        </div>
      ) : null}
    </form>
  );
}
