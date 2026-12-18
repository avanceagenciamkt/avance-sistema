"use client";

import { Pencil } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { generateNextCycleAction, setContractStatusAction } from "@/app/actions/agencia";
import type { ContractStatus } from "@/server/db/schema";
import { Button, LinkButton } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Alert } from "@/ui/surface";

export function ContractActions({ id, status, canGenerate }: { id: string; status: ContractStatus; canGenerate: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const [confirmCancel, setConfirmCancel] = useState(false);

  function setStatus(s: ContractStatus) {
    setError(undefined);
    start(async () => {
      const r = await setContractStatusAction(id, s);
      if (!r.ok) return setError(r.error);
      setConfirmCancel(false);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap justify-end gap-2">
        <LinkButton href={`/app/contratos/${id}?editar=1`} variant="secondary" size="sm">
          <Pencil aria-hidden className="size-4" />
          Editar pacote
        </LinkButton>
        {canGenerate ? (
          <Button
            variant="secondary"
            size="sm"
            disabled={pending}
            onClick={() => {
              setError(undefined);
              start(async () => {
                const r = await generateNextCycleAction(id);
                if (!r.ok) return setError(r.error);
                router.push(`/app/projetos/${r.data.projectId}`);
              });
            }}
          >
            Adiantar próximo mês
          </Button>
        ) : null}
        {status === "active" ? (
          <Button variant="ghost" size="sm" disabled={pending} onClick={() => setStatus("paused")}>
            Pausar
          </Button>
        ) : (
          <Button variant="ghost" size="sm" disabled={pending} onClick={() => setStatus("active")}>
            Retomar
          </Button>
        )}
        <Button variant="ghost" size="sm" disabled={pending} onClick={() => setConfirmCancel(true)}>
          Cancelar contrato
        </Button>
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {confirmCancel ? (
        <Dialog open onClose={() => setConfirmCancel(false)} title="Cancelar contrato?">
          <div className="flex flex-col gap-4">
            <p className="text-[15px] text-text-2">
              Os próximos meses deixam de ser gerados e o contrato não pode ser reativado. Os meses já gerados continuam, com as cobranças
              em aberto. Para pausar por um tempo, use Pausar.
            </p>
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setConfirmCancel(false)}>
                Voltar
              </Button>
              <Button variant="danger" disabled={pending} onClick={() => setStatus("canceled")}>
                Cancelar contrato
              </Button>
            </div>
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}
