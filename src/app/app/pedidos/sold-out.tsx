"use client";

import { useState, useTransition } from "react";
import { setSoldOutAction } from "@/app/actions/pedidos-online";
import { cn } from "@/lib/cn";
import { Alert } from "@/ui/surface";

/** Marca o que acabou hoje: o link para de vender para hoje e volta sozinho amanhã. */
export function SoldOut({ products }: { products: Array<{ id: string; name: string; gone: boolean }> }) {
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const gone = products.filter((p) => p.gone);
  return (
    <details className="mt-8 rounded-lg border border-border bg-surface px-5 py-4">
      <summary className="cursor-pointer font-medium">
        {gone.length ? `Acabou hoje: ${gone.map((p) => p.name).join(", ")}` : "Acabou algum produto hoje?"}
      </summary>
      <p className="mt-2 text-sm text-text-2">Toque no que acabou. O link deixa de vender para hoje e volta sozinho amanhã.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {products.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={p.gone}
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await setSoldOutAction(p.id, !p.gone);
                setError(r.ok ? undefined : r.error);
              })
            }
            className={cn(
              "h-11 rounded-md border px-4 text-sm font-medium",
              p.gone ? "border-danger text-danger line-through" : "border-border-strong hover:bg-surface-2",
            )}
          >
            {p.name}
          </button>
        ))}
      </div>
      {error ? (
        <div className="mt-3">
          <Alert tone="danger">{error}</Alert>
        </div>
      ) : null}
    </details>
  );
}
