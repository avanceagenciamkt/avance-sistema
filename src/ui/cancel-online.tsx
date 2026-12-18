"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/ui/button";
import { Alert } from "@/ui/surface";

/** Cancelar pelo link, com uma confirmação na própria página. */
export function CancelOnline({
  label,
  question,
  action,
}: {
  label: string;
  question: string;
  action: () => Promise<{ ok: true } | { ok: false; error: string }>;
}) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  if (!asking) {
    return (
      <div>
        <Button variant="ghost" className="text-danger hover:text-danger" onClick={() => setAsking(true)}>
          {label}
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3 rounded-md border border-border-strong bg-surface p-4">
      <p>{question}</p>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => setAsking(false)}>
          Voltar
        </Button>
        <Button
          variant="destructive"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await action().catch(() => null);
              if (!r?.ok) return setError(r ? r.error : "Sem conexão. Tente de novo.");
              router.refresh();
            })
          }
        >
          {pending ? "Cancelando…" : "Sim, cancelar"}
        </Button>
      </div>
    </div>
  );
}
