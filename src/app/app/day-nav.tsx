"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { buttonClass } from "@/ui/button";

/** Navegação de dias (Agenda e Pedidos). */
export function DayNav({
  basePath,
  day,
  prev,
  next,
  today,
  label,
}: {
  basePath: string;
  day: string;
  prev: string;
  next: string;
  today: string;
  label: string;
}) {
  const router = useRouter();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link href={`${basePath}?dia=${prev}`} aria-label="Dia anterior" className={buttonClass("secondary", "md", "w-11 px-0")}>
        <ChevronLeft aria-hidden className="size-5" />
      </Link>
      <Link
        href={basePath}
        aria-current={day === today ? "date" : undefined}
        className={buttonClass("secondary", "md", day === today ? "pointer-events-none opacity-60" : undefined)}
      >
        Hoje
      </Link>
      <Link href={`${basePath}?dia=${next}`} aria-label="Próximo dia" className={buttonClass("secondary", "md", "w-11 px-0")}>
        <ChevronRight aria-hidden className="size-5" />
      </Link>
      <label className="sr-only" htmlFor="day-picker">
        Escolher data
      </label>
      <input
        id="day-picker"
        type="date"
        value={day}
        onChange={(e) => e.target.value && router.push(`${basePath}?dia=${e.target.value}`)}
        className="h-11 rounded-md border border-border-strong bg-surface px-3 text-[15px] focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
      />
      <span className="ml-1 font-medium text-text">{label}</span>
    </div>
  );
}
