"use client";

import { useActionState } from "react";
import { saveCustomerAction } from "@/app/actions/clientes";
import { formatPhone } from "@/lib/phone";
import { Button, LinkButton } from "@/ui/button";
import { CheckboxField, TextAreaField, TextField } from "@/ui/field";
import { Alert } from "@/ui/surface";

type Initial = {
  id: string;
  name: string;
  phone: string | null;
  birthday: string | null;
  notes: string | null;
  marketingConsent: boolean;
};

export function CustomerForm({ initial, cancelHref }: { initial?: Initial; cancelHref: string }) {
  const [state, action, pending] = useActionState(saveCustomerAction, undefined);
  const v = state?.values;
  return (
    <form action={action} className="flex flex-col gap-4">
      {state?.error ? <Alert tone="danger">{state.error}</Alert> : null}
      {initial ? <input type="hidden" name="id" value={initial.id} /> : null}
      <TextField label="Nome" name="name" required autoComplete="off" defaultValue={v?.name ?? initial?.name} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Telefone (WhatsApp)"
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="off"
          placeholder="(11) 98765-4321"
          defaultValue={v?.phone ?? formatPhone(initial?.phone)}
          hint="Opcional. Evita cadastro em dobro."
        />
        <TextField label="Aniversário" name="birthday" type="date" defaultValue={v?.birthday ?? initial?.birthday ?? ""} hint="Opcional." />
      </div>
      <TextAreaField
        label="Observações"
        name="notes"
        maxLength={500}
        defaultValue={v?.notes ?? initial?.notes ?? ""}
        hint="Preferências do cliente. Não anote dados de saúde ou documentos."
      />
      <CheckboxField
        name="marketingConsent"
        defaultChecked={v ? v.marketingConsent === "on" : initial?.marketingConsent}
        label="O cliente aceita receber mensagens da loja pelo WhatsApp"
        hint="Pergunte ao cliente. Sem esse aceite, a loja não deve mandar promoções."
      />
      <div className="flex flex-wrap gap-3 pt-1">
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : initial ? "Salvar alterações" : "Cadastrar cliente"}
        </Button>
        <LinkButton href={cancelHref} variant="secondary">
          Cancelar
        </LinkButton>
      </div>
    </form>
  );
}
