import { ChevronRight, Wallet } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { formatDate, formatDateTime, formatTime } from "@/lib/dates";
import { centsToInput, formatBRL } from "@/lib/money";
import { PAYMENT_LABEL } from "@/lib/payments";
import { can } from "@/server/auth/permissions";
import { requireStore } from "@/server/auth/session";
import {
  computeTotals,
  getOpenSession,
  lastClosedSession,
  listSessions,
  sessionMovements,
  userNames,
} from "@/server/cash";
import { db } from "@/server/db";
import type { PaymentMethod } from "@/server/db/schema";
import { Alert, Card, CardHeader, EmptyState, PageHeader } from "@/ui/surface";
import { CashActions, OpenCashForm } from "./cash-forms";
import { DifferenceBadge } from "./difference";

export const metadata: Metadata = { title: "Caixa" };

export default async function CashPage({ searchParams }: PageProps<"/app/caixa">) {
  const { store, role } = await requireStore("cash.operate");
  const canSee = can(role, "reports.view");
  const sp = await searchParams;
  const open = await getOpenSession(db, store.id);

  if (!open) {
    const [last, history] = await Promise.all([
      lastClosedSession(db, store.id),
      canSee ? listSessions(db, store.id, 20) : Promise.resolve([]),
    ]);
    return (
      <>
        <PageHeader back={{ href: "/app/mais", label: "Mais", mobileOnly: true }} title="Caixa" description="Abertura, sangria, suprimento e fechamento por turno." />
        {sp.fechado === "1" ? (
          <div className="mb-4">
            <Alert tone="success">Caixa fechado. A conferência fica disponível para o dono.</Alert>
          </div>
        ) : null}
        <Card>
          <CardHeader
            title="Caixa fechado"
            description={
              last?.closedAt
                ? `Último fechamento em ${formatDateTime(last.closedAt)}.`
                : "Abra o caixa no início do expediente para conferir o dinheiro no fim do dia."
            }
          />
          <OpenCashForm suggestion={last?.countedCents != null ? centsToInput(last.countedCents) : undefined} />
        </Card>
        {canSee ? <SessionHistory sessions={history} /> : null}
      </>
    );
  }

  const [totals, movements, names] = await Promise.all([
    computeTotals(db, open),
    sessionMovements(db, store.id, open.id),
    userNames(db, [open.openedBy]),
  ]);

  return (
    <>
      <PageHeader
        back={{ href: "/app/mais", label: "Mais", mobileOnly: true }}
        title="Caixa aberto"
        description={`Desde ${formatDateTime(open.openedAt)} · aberto por ${names.get(open.openedBy ?? "") ?? "—"}`}
        action={<CashActions />}
      />

      {canSee ? (
        <div className="mb-6 grid gap-4 sm:grid-cols-3">
          <Card>
            <p className="text-sm text-text-2">Dinheiro esperado na gaveta</p>
            <p className="tabular mt-1 text-2xl font-semibold">{formatBRL(totals.expectedCents)}</p>
          </Card>
          <Card>
            <p className="text-sm text-text-2">Vendas no turno</p>
            <p className="tabular mt-1 text-2xl font-semibold">{formatBRL(totals.salesTotal)}</p>
            <p className="text-sm text-text-2">
              {totals.salesCount} {totals.salesCount === 1 ? "venda" : "vendas"}
            </p>
          </Card>
          <Card>
            <p className="text-sm text-text-2">Por forma de pagamento</p>
            <ul className="mt-1 text-sm">
              {Object.entries(totals.byPayment).length === 0 ? <li className="text-text-2">Nenhuma venda ainda</li> : null}
              {Object.entries(totals.byPayment).map(([k, v]) => (
                <li key={k} className="flex justify-between gap-2">
                  <span className="text-text-2">{PAYMENT_LABEL[k as PaymentMethod]}</span>
                  <span className="tabular font-medium">{formatBRL(v)}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      ) : (
        <div className="mb-6">
          <Alert>
            {totals.salesCount} {totals.salesCount === 1 ? "venda registrada" : "vendas registradas"} neste turno. No
            fechamento, você conta o dinheiro da gaveta e o sistema confere.
          </Alert>
        </div>
      )}

      <Card flush>
        <div className="px-5 pt-5">
          <CardHeader title="Movimentos do turno" description="Troco inicial, suprimentos e sangrias." />
        </div>
        <ul className="divide-y divide-border border-t border-border">
          <li className="flex items-center gap-4 px-5 py-3">
            <span className="tabular w-12 shrink-0 text-sm text-text-2">{formatTime(open.openedAt)}</span>
            <div className="flex-1">
              <p className="font-medium">Abertura (troco inicial)</p>
              <p className="text-sm text-text-2">{names.get(open.openedBy ?? "") ?? "—"}</p>
            </div>
            <span className="tabular font-medium">{formatBRL(open.openingCents)}</span>
          </li>
          {movements.map((m) => (
            <li key={m.id} className="flex items-center gap-4 px-5 py-3">
              <span className="tabular w-12 shrink-0 text-sm text-text-2">{formatTime(m.createdAt)}</span>
              <div className="min-w-0 flex-1">
                <p className="font-medium">{m.type === "sangria" ? "Sangria" : "Suprimento"}</p>
                <p className="truncate text-sm text-text-2">
                  {m.reason} · {m.userName ?? "—"}
                </p>
              </div>
              <span className={m.type === "sangria" ? "tabular font-medium text-danger" : "tabular font-medium text-success"}>
                {m.type === "sangria" ? "− " : "+ "}
                {formatBRL(m.amountCents)}
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}

function SessionHistory({ sessions }: { sessions: Awaited<ReturnType<typeof listSessions>> }) {
  const closed = sessions.filter((s) => s.status === "closed");
  return (
    <Card flush className="mt-6">
      <div className="px-5 pt-5">
        <CardHeader title="Fechamentos anteriores" />
      </div>
      {closed.length === 0 ? (
        <EmptyState icon={<Wallet />} title="Nenhum fechamento ainda" />
      ) : (
        <ul className="divide-y divide-border border-t border-border">
          {closed.map((s) => (
            <li key={s.id}>
              <Link href={`/app/caixa/${s.id}`} className="flex items-center gap-4 px-5 py-3 hover:bg-surface-2">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{formatDate(s.openedAt)}</p>
                  <p className="text-sm text-text-2">
                    {formatTime(s.openedAt)} às {s.closedAt ? formatTime(s.closedAt) : "—"} · contado{" "}
                    {formatBRL(s.countedCents ?? 0)}
                  </p>
                </div>
                <DifferenceBadge cents={s.differenceCents ?? 0} />
                <ChevronRight aria-hidden className="size-5 shrink-0 text-text-3" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
