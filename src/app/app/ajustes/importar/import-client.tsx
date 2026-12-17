"use client";

import { CheckCircle2, FileUp } from "lucide-react";
import { useState, useTransition } from "react";
import { importBackupAction, previewImportAction } from "@/app/actions/importar";
import { formatDateTime } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import type { ImportSummary } from "@/server/import";
import { Button, LinkButton } from "@/ui/button";
import { TextAreaField } from "@/ui/field";
import { Alert } from "@/ui/surface";

const MAX_FILE = 30 * 1024 * 1024;

/**
 * Tira do backup o que não é importado (fotos, logo e capa em base64): o arquivo fica bem menor
 * e não precisa trafegar até o servidor.
 */
function slim(raw: string): string {
  try {
    const j = JSON.parse(raw);
    const d = j?.dados;
    if (d?.cfg) {
      delete d.cfg.logo;
      delete d.cfg.cover;
      delete d.cfg.pinh;
      delete d.cfg.rch;
    }
    if (Array.isArray(d?.customers)) for (const c of d.customers) if (c) delete c.photo;
    return JSON.stringify(j);
  } catch {
    return raw; // o servidor responde com a mensagem de arquivo inválido
  }
}

const n = (v: number, one: string, many: string) => `${v.toLocaleString("pt-BR")} ${v === 1 ? one : many}`;

function Counts({ s }: { s: ImportSummary }) {
  const c = s.counts;
  const rows: [string, string][] = [
    ["Clientes", n(c.customers, "cliente", "clientes")],
    ["Vendas", `${n(c.sales, "venda", "vendas")} · ${formatBRL(c.salesCents)}`],
    ["Agenda", n(c.appointments, "horário", "horários")],
    ["Pedidos", n(c.orders, "pedido", "pedidos")],
    ["Despesas", n(c.expenses, "lançamento", "lançamentos")],
    ["Caixa", n(c.cashSessions, "turno fechado", "turnos fechados")],
    ["Serviços e produtos", n(c.services, "item", "itens")],
    ["Equipe", n(c.professionals, "pessoa", "pessoas")],
  ];
  return (
    <dl className="divide-y divide-border rounded-md border border-border">
      {rows.map(([k, v]) => (
        <div key={k} className="flex items-baseline justify-between gap-4 px-4 py-2.5 text-sm">
          <dt className="text-text-2">{k}</dt>
          <dd className="text-right font-medium tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ImportFlow() {
  const [raw, setRaw] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [pasted, setPasted] = useState("");
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [done, setDone] = useState<ImportSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function preview(text: string, name: string) {
    setError(null);
    setSummary(null);
    const body = slim(text);
    start(async () => {
      const r = await previewImportAction(body);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setRaw(body);
      setFileName(name);
      setSummary(r.summary);
    });
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_FILE) {
      setError("O arquivo é grande demais para ser um backup do app.");
      return;
    }
    preview(await file.text(), file.name);
  }

  function confirm() {
    if (!raw) return;
    setError(null);
    start(async () => {
      const r = await importBackupAction(raw);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setDone(r.summary);
      setSummary(null);
      setRaw(null);
    });
  }

  function reset() {
    setSummary(null);
    setRaw(null);
    setFileName("");
    setError(null);
  }

  if (done) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex items-start gap-3 rounded-md bg-success-soft p-4 text-sm text-success">
          <CheckCircle2 aria-hidden className="mt-0.5 size-5 shrink-0" />
          <p>
            <span className="font-medium">Dados de {done.backupStore} importados.</span> Confira os clientes e o
            Painel. Lembre de marcar quem aceita receber mensagens.
          </p>
        </div>
        <Counts s={done} />
        <div className="flex flex-wrap gap-3">
          <LinkButton href="/app/clientes">Ver clientes</LinkButton>
          <LinkButton href="/app/painel" variant="secondary">
            Abrir o Painel
          </LinkButton>
        </div>
      </div>
    );
  }

  if (summary) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-text-2">
          Backup de <span className="font-medium text-text">{summary.backupStore}</span>
          {summary.exportedAt ? `, exportado em ${formatDateTime(new Date(summary.exportedAt))}` : ""}
          {fileName ? ` (${fileName})` : ""}.
        </p>
        {summary.blocker ? <Alert tone="danger">{summary.blocker}</Alert> : null}
        {summary.segmentWarning ? <Alert tone="warning">{summary.segmentWarning}</Alert> : null}
        <Counts s={summary} />
        <div>
          <p className="mb-2 text-sm font-medium">Antes de confirmar</p>
          <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm text-text-2">
            {summary.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </div>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="flex flex-wrap gap-3">
          <Button onClick={confirm} disabled={pending || !!summary.blocker}>
            {pending ? "Importando…" : "Importar dados"}
          </Button>
          <Button variant="secondary" onClick={reset} disabled={pending}>
            Escolher outro arquivo
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <label className="flex cursor-pointer flex-col items-center gap-2 rounded-md border border-dashed border-border-strong px-4 py-8 text-center hover:bg-surface-2 focus-within:ring-2 focus-within:ring-accent/30">
        <FileUp aria-hidden className="size-6 text-text-3" />
        <span className="font-medium">{pending ? "Lendo o backup…" : "Escolher arquivo de backup"}</span>
        <span className="text-sm text-text-2">Arquivo .json exportado pelo app antigo</span>
        <input
          type="file"
          accept=".json,application/json"
          className="sr-only"
          disabled={pending}
          onChange={(e) => {
            void onFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </label>
      <details className="text-sm">
        <summary className="cursor-pointer text-text-2">O app antigo mostrou o backup como texto?</summary>
        <div className="mt-3 flex flex-col gap-3">
          <TextAreaField
            label="Cole aqui o texto do backup"
            rows={5}
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
          />
          <Button
            variant="secondary"
            className="self-start"
            disabled={pending || !pasted.trim()}
            onClick={() => preview(pasted.trim(), "")}
          >
            Ler texto colado
          </Button>
        </div>
      </details>
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </div>
  );
}
