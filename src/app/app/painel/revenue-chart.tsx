"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { formatBRL } from "@/lib/money";

type Day = { day: string; revenueCents: number; count: number };

/** Teto "redondo" do eixo: 1, 2, 2,5 ou 5 × 10ⁿ reais. */
function niceMax(cents: number) {
  const reais = Math.max(cents / 100, 1);
  const pow = 10 ** Math.floor(Math.log10(reais));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * pow >= reais)!;
  return step * pow * 100;
}

function axisLabel(cents: number) {
  const reais = cents / 100;
  if (reais >= 10_000) return `R$ ${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(reais / 1000)} mil`;
  return `R$ ${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 }).format(reais)}`;
}

function dayLabel(day: string) {
  return `${Number(day.slice(8, 10))}/${day.slice(5, 7)}`;
}

const PLOT_H = 180;

/** Faturamento por dia do mês: colunas de uma série, com dica ao passar o mouse ou focar pelo teclado. */
export function RevenueChart({ days, today }: { days: Day[]; today: string | null }) {
  const [active, setActive] = useState<number | null>(null);
  const top = niceMax(Math.max(...days.map((d) => d.revenueCents), 0));
  const ticks = [0, top / 2, top];
  const n = days.length;
  const sel = active !== null ? days[active] : null;

  return (
    <div>
      <div className="relative pl-16">
        {/* Grade e eixo Y */}
        <div className="absolute inset-y-0 left-0 right-0" aria-hidden style={{ height: PLOT_H }}>
          {ticks.map((t) => (
            <div key={t} className="absolute left-0 right-0 flex items-center" style={{ bottom: (t / top) * PLOT_H }}>
              <span className="tabular w-14 shrink-0 translate-y-1/2 pr-2 text-right text-xs text-text-3">{axisLabel(t)}</span>
              <span className="h-px flex-1 bg-border" />
            </div>
          ))}
        </div>

        {/* Colunas */}
        <div
          role="list"
          aria-label="Faturamento por dia"
          className="relative grid"
          style={{ height: PLOT_H, gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}
          onMouseLeave={() => setActive(null)}
        >
          {days.map((d, i) => {
            const h = (d.revenueCents / top) * PLOT_H;
            const future = today !== null && d.day > today;
            return (
              <button
                key={d.day}
                type="button"
                role="listitem"
                aria-label={`${dayLabel(d.day)}: ${formatBRL(d.revenueCents)}, ${d.count} ${d.count === 1 ? "venda" : "vendas"}`}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                className={cn(
                  "group relative flex h-full items-end justify-center outline-none",
                  active === i && "bg-surface-2/70",
                )}
              >
                {d.revenueCents > 0 ? (
                  <span
                    className={cn("block w-[70%] max-w-6 rounded-t bg-accent", future && "opacity-40")}
                    style={{ height: Math.max(h, 2) }}
                  />
                ) : null}
                <span className="pointer-events-none absolute inset-x-0 bottom-0 top-0 rounded-sm ring-focus group-focus-visible:ring-2" />
              </button>
            );
          })}

          {sel && active !== null ? (
            <div
              role="status"
              className="pointer-events-none absolute z-10 whitespace-nowrap rounded-md border border-border bg-surface px-3 py-2 text-sm shadow-card"
              // Ao lado da coluna (nunca por cima da barra), virado para o meio do gráfico.
              style={{
                ...(active < n / 2
                  ? { left: `calc(${((active + 1) / n) * 100}% + 6px)` }
                  : { right: `calc(${((n - active) / n) * 100}% + 6px)` }),
                bottom: Math.max(0, Math.min((sel.revenueCents / top) * PLOT_H - 30, PLOT_H - 72)),
              }}
            >
              <p className="text-text-2">{dayLabel(sel.day)}</p>
              <p className="tabular font-semibold">{formatBRL(sel.revenueCents)}</p>
              <p className="text-text-2">
                {sel.count} {sel.count === 1 ? "venda" : "vendas"}
              </p>
            </div>
          ) : null}
        </div>

        {/* Eixo X: dia 1 e de 5 em 5 */}
        <div className="mt-1 grid" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }} aria-hidden>
          {days.map((d, i) => (
            <span key={d.day} className="tabular text-center text-xs text-text-3">
              {i === 0 || (i + 1) % 5 === 0 ? i + 1 : ""}
            </span>
          ))}
        </div>
      </div>

      <details className="mt-4 text-sm">
        <summary className="cursor-pointer font-medium text-accent">Ver em tabela</summary>
        <table className="mt-3 w-full max-w-md">
          <thead>
            <tr className="text-left text-text-2">
              <th className="py-1 font-medium">Dia</th>
              <th className="py-1 text-right font-medium">Vendas</th>
              <th className="py-1 text-right font-medium">Faturamento</th>
            </tr>
          </thead>
          <tbody>
            {days
              .filter((d) => d.count > 0)
              .map((d) => (
                <tr key={d.day} className="border-t border-border">
                  <td className="tabular py-1.5">{dayLabel(d.day)}</td>
                  <td className="tabular py-1.5 text-right">{d.count}</td>
                  <td className="tabular py-1.5 text-right">{formatBRL(d.revenueCents)}</td>
                </tr>
              ))}
          </tbody>
        </table>
        {days.every((d) => d.count === 0) ? <p className="mt-2 text-text-2">Nenhuma venda neste mês.</p> : null}
      </details>
    </div>
  );
}
