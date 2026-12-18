"use client";

import { useState, useTransition, type FormEvent } from "react";
import { addClosureAction, removeClosureAction } from "@/app/actions/agendamento";
import { cn } from "@/lib/cn";
import { Button } from "@/ui/button";
import { SelectField, TextField } from "@/ui/field";
import { Alert } from "@/ui/surface";

export function Closures({
  closures,
  professionals,
}: {
  closures: Array<{ id: string; who: string; when: string }>;
  professionals: Array<{ id: string; name: string }>;
}) {
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setError(undefined);
    start(async () => {
      const r = await addClosureAction({
        professionalId: String(f.get("pro") ?? "") || null,
        startDay: String(f.get("start") ?? ""),
        endDay: String(f.get("end") ?? ""),
      });
      if (!r.ok) return setError(r.error);
      form.reset();
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {closures.length ? (
        <ul className="divide-y divide-border rounded-md border border-border">
          {closures.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <span>
                <span className="tabular font-medium">{c.when}</span>
                {professionals.length ? <span className="text-text-2"> · {c.who}</span> : null}
              </span>
              <Button
                variant="ghost"
                size="sm"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const r = await removeClosureAction(c.id);
                    setError(r.ok ? undefined : r.error);
                  })
                }
              >
                Remover
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <form onSubmit={add} className={cn("grid items-end gap-3", professionals.length ? "sm:grid-cols-[1fr_1fr_1fr_auto]" : "sm:grid-cols-[1fr_1fr_auto]")}>
        {professionals.length ? (
          <SelectField
            label="Quem"
            name="pro"
            options={[{ value: "", label: "Loja inteira" }, ...professionals.map((p) => ({ value: p.id, label: p.name }))]}
          />
        ) : null}
        <TextField label="De" name="start" type="date" required />
        <TextField label="Até (opcional)" name="end" type="date" />
        <Button type="submit" variant="secondary" disabled={pending}>
          Adicionar
        </Button>
      </form>
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </div>
  );
}
