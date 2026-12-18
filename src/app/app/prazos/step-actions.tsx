"use client";

import { Check, Play } from "lucide-react";
import { useState, useTransition } from "react";
import { setStepStatusAction } from "@/app/actions/agencia";
import type { StepStatus } from "@/server/db/schema";
import { Button } from "@/ui/button";

/** Começar / concluir direto da fila. */
export function StepActions({ id, status, name }: { id: string; status: StepStatus; name: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const go = (to: StepStatus) =>
    start(async () => {
      const r = await setStepStatusAction(id, to);
      setError(r.ok ? undefined : r.error);
    });
  return (
    <div className="flex items-center gap-2">
      {error ? (
        <span role="alert" className="text-sm text-danger">
          {error}
        </span>
      ) : null}
      {status === "todo" ? (
        <Button variant="secondary" size="sm" disabled={pending} onClick={() => go("doing")} aria-label={`Começar ${name}`}>
          <Play aria-hidden className="size-4" />
          Começar
        </Button>
      ) : null}
      <Button size="sm" disabled={pending} onClick={() => go("done")} aria-label={`Concluir ${name}`}>
        <Check aria-hidden className="size-4" />
        Concluir
      </Button>
    </div>
  );
}
