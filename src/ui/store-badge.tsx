import { cn } from "@/lib/cn";

/** Logo da loja, ou a inicial do nome na cor da loja quando não há logo. */
export function StoreBadge({ name, logo, className }: { name: string; logo?: string | null; className?: string }) {
  if (logo) {
    return (
      // A logo é um data URL guardado no banco: next/image não ajuda aqui.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={logo}
        alt=""
        className={cn("size-9 shrink-0 rounded-md border border-border bg-surface object-contain", className)}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-9 shrink-0 place-items-center rounded-md bg-accent text-[15px] font-semibold text-on-accent",
        className,
      )}
    >
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}
