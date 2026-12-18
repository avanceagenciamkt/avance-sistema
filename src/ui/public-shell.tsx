import type { CSSProperties, ReactNode } from "react";
import { accentVars } from "@/lib/color";
import { AvanceSignature } from "@/ui/brand";
import { StoreBadge } from "@/ui/store-badge";

/** Página pública com a cara da loja: logo, nome e cor. */
export function PublicShell({
  store,
  label,
  children,
}: {
  store: { name: string; logo: string | null; accentColor: string };
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col" style={accentVars(store.accentColor) as CSSProperties}>
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex w-full max-w-xl items-center gap-3 px-4 py-4">
          <StoreBadge name={store.name} logo={store.logo} className="size-11 text-lg" />
          <div className="min-w-0">
            <p className="truncate text-lg font-semibold leading-tight">{store.name}</p>
            <p className="text-sm text-text-2">{label}</p>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-xl flex-1 px-4 pb-12 pt-6">{children}</main>
      <footer className="flex justify-center px-6 py-6">
        <AvanceSignature />
      </footer>
    </div>
  );
}
