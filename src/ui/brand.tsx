import { cn } from "@/lib/cn";

/** Marca do produto. Discreta: o protagonista é a loja do cliente. */
export function Brand({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-semibold tracking-tight text-text", className)}>
      <span aria-hidden className="grid size-7 place-items-center rounded-md bg-text text-[13px] font-bold text-bg">
        A
      </span>
      AVANCE <span className="font-normal text-text-2">Sistema</span>
    </span>
  );
}
