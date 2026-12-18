import { ArrowDownRight, ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { addMonths, formatMonth, localMonth } from "@/lib/dates";
import { cn } from "@/lib/cn";
import { formatBRL } from "@/lib/money";
import { buttonClass } from "@/ui/button";

/** Navegação de meses (?mes=2026-12). Não deixa ir além do mês seguinte ao atual. */
export function MonthNav({ basePath, month }: { basePath: string; month: string }) {
  const current = localMonth();
  const next = addMonths(month, 1);
  const label = formatMonth(month);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link
        href={`${basePath}?mes=${addMonths(month, -1)}`}
        aria-label="Mês anterior"
        className={buttonClass("secondary", "md", "w-11 px-0")}
      >
        <ChevronLeft aria-hidden className="size-5" />
      </Link>
      <Link
        href={basePath}
        aria-current={month === current ? "date" : undefined}
        className={buttonClass("secondary", "md", month === current ? "pointer-events-none opacity-60" : undefined)}
      >
        Este mês
      </Link>
      {next <= addMonths(current, 1) ? (
        <Link href={`${basePath}?mes=${next}`} aria-label="Próximo mês" className={buttonClass("secondary", "md", "w-11 px-0")}>
          <ChevronRight aria-hidden className="size-5" />
        </Link>
      ) : null}
      <span className="ml-1 font-medium">{label.charAt(0).toUpperCase() + label.slice(1)}</span>
    </div>
  );
}

/** Variação em %, com seta e cor pelo sentido (subir é bom ou ruim). */
export function Delta({
  current,
  previous,
  label,
  upIsGood = true,
  empty,
}: {
  current: number;
  previous: number;
  label: string;
  upIsGood?: boolean;
  /** Texto quando não há base (período anterior zerado). Sem ele, nada aparece. */
  empty?: string;
}) {
  if (!previous) return empty ? <span className="text-sm text-text-2">{empty}</span> : null;
  const pct = Math.round(((current - previous) / previous) * 100);
  if (pct === 0) return <span className="text-sm text-text-2">Igual {label}</span>;
  const up = pct > 0;
  const good = up === upIsGood;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex flex-wrap items-center gap-1 text-sm">
      <span className={cn("inline-flex items-center gap-0.5 font-medium", good ? "text-success" : "text-danger")}>
        <Icon aria-hidden className="size-4" />
        {up ? "+" : "−"}
        {Math.abs(pct)}%
      </span>
      <span className="text-text-2">{label}</span>
    </span>
  );
}

export function StatTile({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="min-w-0 rounded-lg border border-border bg-surface p-3.5 shadow-card sm:p-4">
      <p className="text-sm text-text-2">{label}</p>
      <p className="tabular mt-1 whitespace-nowrap text-xl font-semibold tracking-tight sm:text-2xl">{value}</p>
      {hint ? <div className="mt-1 text-sm text-text-2">{hint}</div> : null}
    </div>
  );
}

/** Barras horizontais ordenadas, uma série só (uma cor). O valor fica na ponta, em texto comum. */
export function RankedBars({
  rows,
  empty,
  format = formatBRL,
}: {
  rows: Array<{ key: string; label: string; value: number; note?: string }>;
  empty: string;
  format?: (v: number) => string;
}) {
  if (!rows.length) return <p className="text-sm text-text-2">{empty}</p>;
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((r) => (
        <li key={r.key}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate">
              {r.label}
              {r.note ? <span className="text-text-3"> · {r.note}</span> : null}
            </span>
            <span className="tabular shrink-0 font-medium">{format(r.value)}</span>
          </div>
          <div className="h-2 rounded-full bg-surface-2">
            <div
              className="h-2 rounded-full bg-accent"
              style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }}
              aria-hidden
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
