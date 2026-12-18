"use client";

import { ArrowDown, ArrowUp, Check, Plus, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { saveServiceStepsAction } from "@/app/actions/agencia";
import { cn } from "@/lib/cn";
import { Button } from "@/ui/button";
import { Alert } from "@/ui/surface";

type Row = { key: number; name: string; days: string; professionalId: string; pay: string };
let seq = 0;

/** Processo padrão de um serviço: as etapas que todo projeto novo recebe. */
export function ServiceStepsEditor({
  serviceId,
  serviceName,
  initial,
  professionals,
}: {
  serviceId: string;
  serviceName: string;
  initial: Array<{ name: string; days: number; professionalId: string | null; pay: string }>;
  professionals: Array<{ id: string; name: string }>;
}) {
  const [rows, setRows] = useState<Row[]>(() =>
    initial.map((s) => ({ key: ++seq, name: s.name, days: String(s.days), professionalId: s.professionalId ?? "", pay: s.pay })),
  );
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();

  const update = (key: number, patch: Partial<Row>) => {
    setSaved(false);
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };
  const move = (i: number, d: -1 | 1) =>
    setRows((rs) => {
      const next = [...rs];
      [next[i], next[i + d]] = [next[i + d], next[i]];
      return next;
    });

  const totalDays = rows.reduce((n, r) => n + (Number(r.days) || 0), 0);
  const control = "h-10 w-full rounded-md border border-border-strong bg-surface px-2.5 text-[15px]";

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-text-2">
        {rows.length ? `${rows.length} etapas · cerca de ${totalDays} dia(s) do início à entrega.` : "Sem etapas: projetos com este serviço começam vazios."}
      </p>
      {rows.length ? (
        <ol className="flex flex-col gap-2">
          <li aria-hidden className="hidden grid-cols-[1fr_72px_160px_110px_auto] gap-2 px-1 text-xs font-medium text-text-3 md:grid">
            <span>Etapa</span>
            <span>Dias</span>
            <span>Responsável padrão</span>
            <span>Valor (R$)</span>
            <span />
          </li>
          {rows.map((r, i) => (
            <li key={r.key} className="grid grid-cols-2 gap-2 rounded-md border border-border p-2 md:grid-cols-[1fr_72px_160px_110px_auto] md:border-0 md:p-0">
              <input
                aria-label={`Nome da etapa ${i + 1}`}
                className={cn(control, "col-span-2 md:col-span-1")}
                value={r.name}
                maxLength={60}
                onChange={(e) => update(r.key, { name: e.target.value })}
              />
              <input
                aria-label={`Dias da etapa ${r.name}`}
                className={control}
                type="number"
                min={0}
                max={90}
                value={r.days}
                onChange={(e) => update(r.key, { days: e.target.value })}
              />
              <select
                aria-label={`Responsável por ${r.name}`}
                className={control}
                value={r.professionalId}
                onChange={(e) => update(r.key, { professionalId: e.target.value })}
              >
                <option value="">Ninguém</option>
                {professionals.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <input
                aria-label={`Valor pago por ${r.name}`}
                className={control}
                inputMode="decimal"
                placeholder="0,00"
                value={r.pay}
                onChange={(e) => update(r.key, { pay: e.target.value })}
              />
              <div className="col-span-2 flex justify-end md:col-span-1">
                <Button variant="ghost" size="sm" aria-label="Subir" disabled={i === 0} onClick={() => move(i, -1)}>
                  <ArrowUp aria-hidden className="size-4" />
                </Button>
                <Button variant="ghost" size="sm" aria-label="Descer" disabled={i === rows.length - 1} onClick={() => move(i, 1)}>
                  <ArrowDown aria-hidden className="size-4" />
                </Button>
                <Button variant="ghost" size="sm" aria-label={`Remover ${r.name}`} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                  <Trash2 aria-hidden className="size-4" />
                </Button>
              </div>
            </li>
          ))}
        </ol>
      ) : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setRows((rs) => [...rs, { key: ++seq, name: "", days: "1", professionalId: "", pay: "" }])}
        >
          <Plus aria-hidden className="size-4" />
          Etapa
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={pending}
          onClick={() => {
            setError(undefined);
            start(async () => {
              const r = await saveServiceStepsAction(
                serviceId,
                rows.map((x) => ({ name: x.name, days: Number(x.days) || 0, professionalId: x.professionalId || null, pay: x.pay })),
              );
              if (!r.ok) return setError(r.error);
              setSaved(true);
            });
          }}
        >
          {pending ? "Salvando…" : `Salvar processo de ${serviceName}`}
        </Button>
        {saved ? (
          <span role="status" className="inline-flex items-center gap-1 text-sm text-success">
            <Check aria-hidden className="size-4" /> Salvo
          </span>
        ) : null}
      </div>
    </div>
  );
}
