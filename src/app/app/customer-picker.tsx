"use client";

import { Search, UserPlus, X } from "lucide-react";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import {
  quickCreateCustomerAction,
  searchCustomersAction,
  type CustomerOption,
} from "@/app/actions/balcao";
import { initials } from "@/lib/text";
import { Button } from "@/ui/button";
import { TextField } from "@/ui/field";
import { Alert } from "@/ui/surface";

export function CustomerPicker({
  value,
  onChange,
  canCreate,
  loyaltyTotal,
  emptyHint = "Sem cliente, a venda entra no faturamento, mas não dá carimbo.",
}: {
  value: CustomerOption | null;
  onChange: (c: CustomerOption | null) => void;
  canCreate: boolean;
  loyaltyTotal: number | null;
  emptyHint?: string;
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<CustomerOption[]>([]);
  const [searched, setSearched] = useState(false);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState({ name: "", phone: "" });
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const listId = useId();
  const seq = useRef(0);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    const n = ++seq.current;
    const t = setTimeout(async () => {
      const r = await searchCustomersAction(term);
      if (n === seq.current) {
        setResults(r);
        setSearched(true);
      }
    }, 200);
    return () => clearTimeout(t);
  }, [q]);

  const term = q.trim();
  const showResults = term.length >= 2;

  if (value) {
    return (
      <div className="flex items-center gap-3">
        <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-accent-soft font-semibold text-accent">
          {initials(value.name)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{value.name}</p>
          <p className="truncate text-sm text-text-2">{value.phone ?? "Sem telefone"}</p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => onChange(null)}>
          <X aria-hidden className="size-4" />
          Trocar
        </Button>
      </div>
    );
  }

  function pick(c: CustomerOption) {
    onChange(c);
    setQ("");
    setResults([]);
    setSearched(false);
  }

  function create() {
    setError(undefined);
    start(async () => {
      const r = await quickCreateCustomerAction(draft);
      if (!r.ok) return setError(r.error);
      setCreating(false);
      pick(r.data);
    });
  }

  function startCreating() {
    const digits = /^[\d\s().+-]+$/.test(term);
    setDraft({ name: digits ? "" : term, phone: digits ? term : "" });
    setError(undefined);
    setCreating(true);
  }

  if (creating) {
    // Sem <form>: o seletor fica dentro de outros formulários (agendamento) e o React 19 não apaga o que foi digitado.
    const onEnter = (e: React.KeyboardEvent) => {
      if (e.key === "Enter") {
        e.preventDefault();
        create();
      }
    };
    return (
      <div className="flex flex-col gap-3">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label="Nome"
            required
            autoFocus
            autoComplete="off"
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            onKeyDown={onEnter}
          />
          <TextField
            label="Telefone (WhatsApp)"
            type="tel"
            inputMode="tel"
            autoComplete="off"
            value={draft.phone}
            onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
            onKeyDown={onEnter}
            placeholder="(11) 98765-4321"
          />
        </div>
        <div className="flex gap-2">
          <Button size="sm" onClick={create} disabled={pending}>
            {pending ? "Salvando…" : "Cadastrar e selecionar"}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setCreating(false)}>
            Cancelar
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div>
      <label htmlFor={`${listId}-q`} className="sr-only">
        Buscar cliente
      </label>
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-[18px] -translate-y-1/2 text-text-3" />
        <input
          id={`${listId}-q`}
          type="search"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            if (e.target.value.trim().length < 2) {
              setResults([]);
              setSearched(false);
            }
          }}
          placeholder="Buscar cliente por nome ou telefone"
          autoComplete="off"
          aria-controls={listId}
          className="h-12 w-full rounded-md border border-border-strong bg-surface pl-10 pr-3 text-base placeholder:text-text-3 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
        />
      </div>

      {showResults ? (
        <ul id={listId} aria-label="Clientes encontrados" className="mt-2 divide-y divide-border rounded-md border border-border">
          {results.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => pick(c)}
                className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-surface-2"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{c.name}</span>
                  <span className="block truncate text-sm text-text-2">{c.phone ?? "Sem telefone"}</span>
                </span>
                {loyaltyTotal ? (
                  <span className="tabular text-sm text-text-2">
                    {c.stamps}/{loyaltyTotal}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
          {searched && results.length === 0 ? (
            <li className="px-3 py-2.5 text-sm text-text-2">Nenhum cliente com “{term}”.</li>
          ) : null}
          {canCreate ? (
            <li>
              <button
                type="button"
                onClick={() => startCreating()}
                className="flex w-full items-center gap-2 px-3 py-2.5 text-left font-medium text-accent hover:bg-surface-2"
              >
                <UserPlus aria-hidden className="size-[18px]" />
                Cadastrar novo cliente
              </button>
            </li>
          ) : null}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-text-2">
          {emptyHint}
          {canCreate ? (
            <>
              {" "}
              <button type="button" onClick={() => startCreating()} className="font-medium text-accent hover:underline">
                Cadastrar novo
              </button>
            </>
          ) : null}
        </p>
      )}
    </div>
  );
}
