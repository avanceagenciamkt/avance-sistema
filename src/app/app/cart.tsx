"use client";

import { Minus, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { formatBRL, parseBRL } from "@/lib/money";
import { PAYMENT_OPTIONS } from "@/lib/payments";
import type { PaymentMethod } from "@/server/db/schema";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { TextField } from "@/ui/field";

export type ServiceOption = { id: string; name: string; priceCents: number; durationMin?: number | null };

export type Line =
  | { key: string; serviceId: string; description: string; unitPriceCents: number; quantity: number }
  | { key: string; serviceId: null; description: string; unitPriceCents: number; quantity: number };

/** Itens escolhidos (Balcão e Pedidos). */
export function useCart() {
  const [lines, setLines] = useState<Line[]>([]);
  const total = useMemo(() => lines.reduce((n, l) => n + l.unitPriceCents * l.quantity, 0), [lines]);

  function addService(s: ServiceOption) {
    setLines((ls) => {
      const found = ls.find((l) => l.serviceId === s.id);
      if (found) return ls.map((l) => (l === found ? { ...l, quantity: Math.min(99, l.quantity + 1) } : l));
      return [...ls, { key: s.id, serviceId: s.id, description: s.name, unitPriceCents: s.priceCents, quantity: 1 }];
    });
  }
  function addExtra(description: string, unitPriceCents: number) {
    setLines((ls) => [...ls, { key: crypto.randomUUID(), serviceId: null, description, unitPriceCents, quantity: 1 }]);
  }
  function changeQty(key: string, delta: number) {
    setLines((ls) =>
      ls.flatMap((l) => {
        if (l.key !== key) return [l];
        const q = l.quantity + delta;
        return q <= 0 ? [] : [{ ...l, quantity: Math.min(99, q) }];
      }),
    );
  }
  /** Formato aceito pelo servidor: serviço por ID (preço do cadastro) ou item avulso. */
  const payload = lines.map((l) =>
    l.serviceId
      ? { serviceId: l.serviceId, quantity: l.quantity }
      : { description: l.description, unitPriceCents: l.unitPriceCents, quantity: l.quantity },
  );
  return { lines, total, addService, addExtra, changeQty, clear: () => setLines([]), payload };
}

export function ServiceGrid({
  services,
  lines,
  onAdd,
}: {
  services: ServiceOption[];
  lines: Line[];
  onAdd: (s: ServiceOption) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {services.map((s) => {
        const qty = lines.find((l) => l.serviceId === s.id)?.quantity ?? 0;
        return (
          <button
            key={s.id}
            type="button"
            onClick={() => onAdd(s)}
            aria-label={`Adicionar ${s.name}, ${formatBRL(s.priceCents)}`}
            className={cn(
              "relative flex min-h-[72px] flex-col items-start justify-between rounded-md border px-3 py-2.5 text-left transition-colors duration-100",
              qty ? "border-accent bg-accent-soft" : "border-border-strong bg-surface hover:border-text-3 hover:bg-surface-2",
            )}
          >
            <span className="font-medium leading-snug">{s.name}</span>
            <span className="tabular text-sm text-text-2">{formatBRL(s.priceCents)}</span>
            {qty ? (
              <span className="tabular absolute right-2 top-2 grid size-6 place-items-center rounded-full bg-accent text-xs font-semibold text-on-accent">
                {qty}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export function CartLines({ lines, onQty, empty }: { lines: Line[]; onQty: (key: string, d: number) => void; empty: string }) {
  if (!lines.length) return <p className="text-sm text-text-2">{empty}</p>;
  return (
    <ul className="flex flex-col gap-2">
      {lines.map((l) => (
        <li key={l.key} className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px]">{l.description}</p>
            <p className="tabular text-sm text-text-2">{formatBRL(l.unitPriceCents * l.quantity)}</p>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onQty(l.key, -1)}
              aria-label={l.quantity === 1 ? `Remover ${l.description}` : `Diminuir ${l.description}`}
              className="grid size-9 place-items-center rounded-md border border-border-strong hover:bg-surface-2"
            >
              {l.quantity === 1 ? <Trash2 aria-hidden className="size-4" /> : <Minus aria-hidden className="size-4" />}
            </button>
            <span className="tabular w-6 text-center font-medium" aria-label={`Quantidade ${l.quantity}`}>
              {l.quantity}
            </span>
            <button
              type="button"
              onClick={() => onQty(l.key, 1)}
              aria-label={`Aumentar ${l.description}`}
              className="grid size-9 place-items-center rounded-md border border-border-strong hover:bg-surface-2"
            >
              <Plus aria-hidden className="size-4" />
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function ExtraItemDialog({
  open,
  onClose,
  onAdd,
}: {
  open: boolean;
  onClose: () => void;
  onAdd: (description: string, cents: number) => void;
}) {
  const [error, setError] = useState<string>();
  function submit(form: FormData) {
    const description = String(form.get("description") ?? "").trim();
    const cents = parseBRL(String(form.get("value") ?? ""));
    if (description.length < 2) return setError("Descreva o item.");
    if (!cents) return setError("Informe um valor válido. Ex.: 25,90");
    setError(undefined);
    onAdd(description, cents);
    onClose();
  }
  return (
    <Dialog open={open} onClose={onClose} title="Item avulso">
      <form action={submit} className="flex flex-col gap-4">
        <TextField label="Descrição" name="description" required maxLength={60} autoComplete="off" />
        <TextField label="Valor (R$)" name="value" required inputMode="decimal" placeholder="0,00" autoComplete="off" error={error} />
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit">Adicionar</Button>
        </div>
      </form>
    </Dialog>
  );
}

export function PaymentPicker({
  value,
  onChange,
  name = "payment",
}: {
  value: PaymentMethod | null;
  onChange: (p: PaymentMethod) => void;
  name?: string;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">Pagamento</legend>
      <div className="grid grid-cols-3 gap-2">
        {PAYMENT_OPTIONS.map((p) => (
          <label
            key={p.value}
            className={cn(
              "flex h-10 cursor-pointer items-center justify-center rounded-md border text-sm font-medium has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus",
              value === p.value ? "border-accent bg-accent-soft text-accent" : "border-border-strong text-text-2 hover:bg-surface-2",
            )}
          >
            <input
              type="radio"
              name={name}
              value={p.value}
              checked={value === p.value}
              onChange={() => onChange(p.value)}
              className="sr-only"
            />
            {p.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
