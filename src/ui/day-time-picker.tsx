"use client";

import { WEEKDAYS, weekdayOf } from "@/lib/booking";
import { cn } from "@/lib/cn";
import { formatLongDay } from "@/lib/dates";

export type OpenDay = { day: string; times: string[] };

const PERIODS = [
  { label: "Manhã", from: "00:00", to: "12:00" },
  { label: "Tarde", from: "12:00", to: "18:00" },
  { label: "Noite", from: "18:00", to: "24:00" },
];

/** Aparência de uma opção de toque: serviço, profissional, dia, hora. */
export const option = (active: boolean) =>
  cn(
    "rounded-md border transition-colors duration-100",
    active ? "border-accent bg-accent-soft ring-1 ring-accent" : "border-border-strong bg-surface hover:bg-surface-2",
  );

/** Dias em uma faixa e, abaixo, os horários livres do dia escolhido. */
export function DayTimePicker({
  days,
  day,
  time,
  onDay,
  onTime,
}: {
  days: OpenDay[];
  day: string;
  time: string | undefined;
  onDay: (day: string) => void;
  onTime: (time: string) => void;
}) {
  const times = days.find((d) => d.day === day)?.times ?? [];
  return (
    <>
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-3">
        {days.map((d) => (
          <button
            key={d.day}
            type="button"
            disabled={!d.times.length}
            aria-pressed={d.day === day}
            aria-label={formatLongDay(d.day)}
            onClick={() => onDay(d.day)}
            className={cn(option(d.day === day), "flex w-16 shrink-0 flex-col items-center py-2 disabled:opacity-40")}
          >
            <span className="text-xs text-text-2">{WEEKDAYS[weekdayOf(d.day)].slice(0, 3)}</span>
            <span className="tabular text-lg font-semibold leading-tight">{d.day.slice(8)}</span>
            <span className="tabular text-xs text-text-2">/{d.day.slice(5, 7)}</span>
          </button>
        ))}
      </div>
      <p className="mb-3 mt-1 font-medium">{formatLongDay(day)}</p>
      <div className="flex flex-col gap-4">
        {PERIODS.map((p) => {
          const list = times.filter((t) => t >= p.from && t < p.to);
          return list.length ? (
            <div key={p.label}>
              <p className="mb-2 text-sm text-text-2">{p.label}</p>
              <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                {list.map((t) => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={t === time}
                    onClick={() => onTime(t)}
                    className={cn(option(t === time), "tabular h-11 text-center font-medium")}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          ) : null;
        })}
      </div>
    </>
  );
}
