import type { Punctuality } from "@/server/agency";
import { formatDate } from "@/lib/dates";
import { Badge } from "@/ui/surface";

const LABEL: Record<Punctuality, { text: string; tone: "info" | "success" | "warning" | "danger" }> = {
  done_on_time: { text: "No prazo", tone: "success" },
  done_late: { text: "Entregue com atraso", tone: "warning" },
  late: { text: "Atrasado", tone: "danger" },
  due_soon: { text: "Vence logo", tone: "warning" },
  on_track: { text: "No prazo", tone: "info" },
};

/** Data do prazo com a situação ao lado (cor + texto, nunca só cor). */
export function DueBadge({ due, state, compact = false }: { due: string; state: Punctuality; compact?: boolean }) {
  const l = LABEL[state];
  return (
    <span className="inline-flex items-center gap-2 text-sm">
      <span className="tabular text-text-2">{formatDate(due).slice(0, 5)}</span>
      {compact && state === "on_track" ? null : <Badge tone={l.tone}>{l.text}</Badge>}
    </span>
  );
}

/** Barra de progresso com o texto do lado. */
export function Progress({ done, total }: { done: number; total: number }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="flex items-center gap-3">
      <div
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Etapas concluídas"
        className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2"
      >
        <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
      </div>
      <span className="tabular w-24 shrink-0 text-right text-sm text-text-2">
        {done}/{total} etapas
      </span>
    </div>
  );
}
