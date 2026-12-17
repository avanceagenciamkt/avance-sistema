import { ChevronRight, Search, UserPlus, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { daysSince } from "@/lib/dates";
import { can } from "@/server/auth/permissions";
import { phoneFor } from "@/server/auth/actor";
import { requireStore } from "@/server/auth/session";
import { searchCustomers } from "@/server/customers";
import { db } from "@/server/db";
import { LinkButton } from "@/ui/button";
import { Alert, Card, EmptyState, PageHeader } from "@/ui/surface";

export const metadata: Metadata = { title: "Clientes" };

const LIMIT = 100;

function lastVisit(d: Date | null) {
  if (!d) return "Sem visitas";
  const n = daysSince(d);
  return n === 0 ? "Veio hoje" : n === 1 ? "Veio ontem" : `Há ${n} dias`;
}

export default async function CustomersPage({ searchParams }: PageProps<"/app/clientes">) {
  const { store, role } = await requireStore("customers.view");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.slice(0, 60) : "";
  const deleted = sp.excluido === "1";
  const rows = await searchCustomers(db, store.id, q, LIMIT);

  return (
    <>
      <PageHeader
        title="Clientes"
        description="Cadastro, histórico e cartão fidelidade."
        action={
          can(role, "customers.edit") ? (
            <LinkButton href="/app/clientes/novo">
              <UserPlus aria-hidden className="size-[18px]" />
              Novo cliente
            </LinkButton>
          ) : null
        }
      />

      {deleted ? (
        <div className="mb-4">
          <Alert tone="success">Cliente excluído. As vendas dele continuam no faturamento, sem o nome.</Alert>
        </div>
      ) : null}

      <form role="search" className="mb-4">
        <label htmlFor="q" className="sr-only">
          Buscar cliente
        </label>
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-[18px] -translate-y-1/2 text-text-3" />
          <input
            id="q"
            name="q"
            type="search"
            defaultValue={q}
            placeholder="Buscar por nome ou telefone"
            className="h-11 w-full rounded-md border border-border-strong bg-surface pl-10 pr-3 text-[15px] placeholder:text-text-3 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
          />
        </div>
      </form>

      <Card flush>
        {rows.length === 0 ? (
          <EmptyState icon={<Users />} title={q ? "Nenhum cliente encontrado" : "Nenhum cliente ainda"}>
            {q ? "Confira a grafia ou busque pelo telefone." : "Cadastre aqui ou direto no Balcão, na hora do atendimento."}
          </EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((c) => {
              const complete = store.loyaltyEnabled && c.stamps >= store.loyaltyTotal;
              return (
                <li key={c.id}>
                  <Link
                    href={`/app/clientes/${c.id}`}
                    className="flex items-center gap-4 px-5 py-3.5 hover:bg-surface-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{c.name}</p>
                      <p className="truncate text-sm text-text-2">
                        {[phoneFor(role, c.phone), lastVisit(c.lastVisitAt)].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    {store.loyaltyEnabled ? (
                      <span
                        className={
                          complete
                            ? "rounded-sm bg-success-soft px-2 py-0.5 text-sm font-medium text-success"
                            : "tabular text-sm text-text-2"
                        }
                      >
                        {complete ? "Brinde liberado" : `${c.stamps}/${store.loyaltyTotal}`}
                      </span>
                    ) : null}
                    <ChevronRight aria-hidden className="size-5 shrink-0 text-text-3" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      {rows.length === LIMIT ? (
        <p className="mt-3 text-sm text-text-2">Mostrando os {LIMIT} mais recentes. Use a busca para achar os demais.</p>
      ) : null}
    </>
  );
}
