"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useTransition } from "react";
import { switchStoreAction } from "@/app/actions/store";

/** Troca de loja para quem participa de mais de uma, e atalho para criar outra (quem pode criar agência). */
export function StoreSwitcher({
  current,
  stores,
  canCreate,
}: {
  current: string;
  stores: Array<{ id: string; name: string }>;
  canCreate: boolean;
}) {
  const [pending, start] = useTransition();
  if (stores.length < 2 && !canCreate) return null;
  return (
    <div className="flex items-center gap-2 border-b border-border px-4 py-2.5">
      {stores.length > 1 ? (
        <select
          aria-label="Trocar de loja"
          value={current}
          disabled={pending}
          onChange={(e) => {
            const id = e.target.value;
            start(() => switchStoreAction(id));
          }}
          className="h-9 min-w-0 flex-1 rounded-md border border-border-strong bg-surface px-2 text-sm"
        >
          {stores.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      ) : (
        <span className="flex-1" />
      )}
      {canCreate ? (
        <Link
          href="/nova-loja?outra=1"
          className="inline-flex h-9 shrink-0 items-center gap-1 rounded-md px-2 text-sm font-medium text-text-2 hover:bg-surface-2 hover:text-text"
        >
          <Plus aria-hidden className="size-4" />
          Nova loja
        </Link>
      ) : null}
    </div>
  );
}
