import { Check, Gift } from "lucide-react";
import { cn } from "@/lib/cn";

/** Cartão fidelidade: um círculo por carimbo, o último é o brinde. */
export function StampCard({
  stamps,
  total,
  reward,
  compact,
}: {
  stamps: number;
  total: number;
  reward: string;
  compact?: boolean;
}) {
  const filled = Math.min(stamps, total);
  const complete = stamps >= total;
  const missing = total - filled;
  return (
    <div>
      <div
        role="img"
        aria-label={`${filled} de ${total} carimbos`}
        className={cn("grid gap-1.5", compact ? "grid-cols-10" : "grid-cols-5 sm:grid-cols-10")}
      >
        {Array.from({ length: total }, (_, i) => {
          const on = i < filled;
          const last = i === total - 1;
          return (
            <span
              key={i}
              className={cn(
                "grid aspect-square place-items-center rounded-full border",
                compact ? "max-w-7" : "max-w-10",
                on ? "border-accent bg-accent text-on-accent" : "border-dashed border-border-strong text-text-3",
              )}
            >
              {last ? (
                <Gift aria-hidden className={compact ? "size-3" : "size-4"} strokeWidth={2} />
              ) : on ? (
                <Check aria-hidden className={compact ? "size-3" : "size-4"} strokeWidth={2.5} />
              ) : null}
            </span>
          );
        })}
      </div>
      {!compact ? (
        <p className="mt-2 text-sm text-text-2">
          <span className="tabular font-medium text-text">
            {filled} de {total}
          </span>
          {" · "}
          {complete ? (
            <span className="font-medium text-success">Cartão completo: {reward}</span>
          ) : (
            <>
              faltam {missing} para {reward}
            </>
          )}
        </p>
      ) : null}
    </div>
  );
}
