"use client";

import { useActionState } from "react";
import { createStoreAction } from "@/app/actions/store";
import { ALL_SEGMENT_OPTIONS, SEGMENT_OPTIONS } from "@/lib/segments";
import { Button } from "@/ui/button";
import { SelectField, TextField } from "@/ui/field";
import { Alert } from "@/ui/surface";

export function NewStoreForm({ allSegments = false }: { allSegments?: boolean }) {
  const [state, action, pending] = useActionState(createStoreAction, undefined);
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {state?.error ? <Alert tone="danger">{state.error}</Alert> : null}
      <TextField label="Nome da loja" name="storeName" required defaultValue={state?.values?.storeName} error={state?.fields?.storeName} />
      <SelectField
        label="Tipo de negócio"
        name="segment"
        defaultValue={state?.values?.segment ?? ""}
        required
        error={state?.fields?.segment}
        options={[{ value: "", label: "Escolha…" }, ...(allSegments ? ALL_SEGMENT_OPTIONS : SEGMENT_OPTIONS)]}
      />
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Criando…" : "Criar loja"}
      </Button>
    </form>
  );
}
