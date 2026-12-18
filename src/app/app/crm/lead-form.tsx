"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createLeadAction, updateLeadAction } from "@/app/actions/agencia";
import { LEAD_SOURCE_LABEL } from "@/lib/agency-labels";
import { LEAD_SOURCES, type LeadSource } from "@/server/db/schema";
import { Button } from "@/ui/button";
import { CheckboxField, SelectField, TextAreaField, TextField } from "@/ui/field";
import { Alert } from "@/ui/surface";

export type LeadFormValues = {
  name: string;
  company: string;
  phone: string;
  email: string;
  source: LeadSource;
  value: string;
  hasBudget: boolean;
  isDecisionMaker: boolean;
  hasNeed: boolean;
  hasTiming: boolean;
  nextAction: string;
  nextActionDate: string;
  notes: string;
};

export const EMPTY_LEAD: LeadFormValues = {
  name: "",
  company: "",
  phone: "",
  email: "",
  source: "instagram",
  value: "",
  hasBudget: false,
  isDecisionMaker: false,
  hasNeed: false,
  hasTiming: false,
  nextAction: "",
  nextActionDate: "",
  notes: "",
};

/** Cadastro e edição do lead. Sem `id` cria e abre a ficha; com `id` salva no lugar. */
export function LeadForm({
  id,
  initial,
  today,
  seeMoney,
  onCancel,
  onSaved,
}: {
  id?: string;
  initial: LeadFormValues;
  today: string;
  seeMoney: boolean;
  onCancel?: () => void;
  onSaved?: () => void;
}) {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const input = {
          name: String(f.get("name") ?? ""),
          company: String(f.get("company") ?? ""),
          phone: String(f.get("phone") ?? ""),
          email: String(f.get("email") ?? ""),
          source: String(f.get("source") ?? "outro") as LeadSource,
          value: String(f.get("value") ?? ""),
          hasBudget: f.get("hasBudget") === "on",
          isDecisionMaker: f.get("isDecisionMaker") === "on",
          hasNeed: f.get("hasNeed") === "on",
          hasTiming: f.get("hasTiming") === "on",
          nextAction: String(f.get("nextAction") ?? ""),
          nextActionDate: String(f.get("nextActionDate") ?? ""),
          notes: String(f.get("notes") ?? ""),
        };
        setError(undefined);
        setSaved(false);
        start(async () => {
          if (id) {
            const r = await updateLeadAction(id, input);
            if (!r.ok) return setError(r.error);
            setSaved(true);
            onSaved?.();
          } else {
            const r = await createLeadAction(input);
            if (!r.ok) return setError(r.error);
            router.push(`/app/crm/${r.data.id}`);
          }
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Nome do contato" name="name" required maxLength={80} defaultValue={initial.name} autoComplete="off" />
        <TextField label="Empresa" name="company" maxLength={80} defaultValue={initial.company} autoComplete="off" />
        <TextField label="WhatsApp / telefone" name="phone" inputMode="tel" defaultValue={initial.phone} placeholder="(41) 99999-9999" />
        <TextField label="E-mail" name="email" type="email" defaultValue={initial.email} />
        <SelectField
          label="Origem"
          name="source"
          defaultValue={initial.source}
          options={LEAD_SOURCES.map((s) => ({ value: s, label: LEAD_SOURCE_LABEL[s] }))}
        />
        {seeMoney ? (
          <TextField label="Valor estimado por mês (R$)" name="value" inputMode="decimal" defaultValue={initial.value} placeholder="0,00" />
        ) : (
          <input type="hidden" name="value" value={initial.value} />
        )}
      </div>

      <fieldset className="rounded-md border border-border p-4">
        <legend className="px-1 text-sm font-medium">Qualificação</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <CheckboxField name="hasBudget" defaultChecked={initial.hasBudget} label="Tem verba para investir" />
          <CheckboxField name="isDecisionMaker" defaultChecked={initial.isDecisionMaker} label="Fala com quem decide" />
          <CheckboxField name="hasNeed" defaultChecked={initial.hasNeed} label="Necessidade clara" />
          <CheckboxField name="hasTiming" defaultChecked={initial.hasTiming} label="Quer começar em até 30 dias" />
        </div>
        <p className="mt-3 text-sm text-text-2">3 ou 4 marcados: lead quente. 2: morno. 0 ou 1: frio.</p>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-[1fr_180px]">
        <TextField
          label="Próximo passo"
          name="nextAction"
          maxLength={120}
          defaultValue={initial.nextAction}
          placeholder="Ex.: Enviar proposta, ligar para retorno"
        />
        <TextField label="Quando" name="nextActionDate" type="date" min={id ? undefined : today} defaultValue={initial.nextActionDate} />
      </div>
      <TextAreaField label="Observações" name="notes" maxLength={2000} defaultValue={initial.notes} placeholder="O que o lead precisa, concorrentes, objeções…" />

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {saved ? <Alert tone="success">Lead atualizado.</Alert> : null}
      <div className="flex justify-end gap-3">
        {onCancel ? (
          <Button variant="secondary" onClick={onCancel}>
            Cancelar
          </Button>
        ) : null}
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : id ? "Salvar" : "Cadastrar lead"}
        </Button>
      </div>
    </form>
  );
}
