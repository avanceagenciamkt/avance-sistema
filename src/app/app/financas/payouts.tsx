"use client";

import { useState, useTransition } from "react";
import { launchPayoutAction } from "@/app/actions/agencia";
import { formatBRL } from "@/lib/money";
import { Button } from "@/ui/button";
import { Alert } from "@/ui/surface";

/** Repasses da agência: etapas concluídas com valor, ainda não lançadas como conta a pagar. */
export function PayoutTable({ rows }: { rows: Array<{ professionalId: string; name: string; count: number; totalCents: number }> }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string }>();
  return (
    <div className="px-5 pb-5">
      {msg ? (
        <div className="mb-3">
          <Alert tone={msg.tone}>{msg.text}</Alert>
        </div>
      ) : null}
      {rows.length === 0 ? (
        <p className="text-sm text-text-2">Nada a repassar: nenhuma etapa concluída com valor em aberto.</p>
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border">
          {rows.map((r) => (
            <li key={r.professionalId} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{r.name}</span>
                <span className="block text-sm text-text-2">
                  {r.count} {r.count === 1 ? "etapa entregue" : "etapas entregues"}
                </span>
              </span>
              <span className="tabular font-semibold">{formatBRL(r.totalCents)}</span>
              <Button
                size="sm"
                variant="secondary"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const res = await launchPayoutAction(r.professionalId);
                    setMsg(
                      res.ok
                        ? { tone: "success", text: `Repasse de ${r.name} lançado em Contas: ${formatBRL(res.data.totalCents)}.` }
                        : { tone: "danger", text: res.error },
                    );
                  })
                }
              >
                Lançar repasse
              </Button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-sm text-text-2">
        O repasse vira uma conta a pagar de hoje, na categoria Equipe. Se excluir a conta, as etapas voltam para esta lista.
      </p>
    </div>
  );
}
