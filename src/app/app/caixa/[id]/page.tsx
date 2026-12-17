import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { formatDate, formatDateTime, formatTime } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { PAYMENT_LABEL } from "@/lib/payments";
import { requireStore } from "@/server/auth/session";
import { computeTotals, getSession, sessionMovements, sessionSales, userNames } from "@/server/cash";
import { db } from "@/server/db";
import { PAYMENT_METHODS } from "@/server/db/schema";
import { LinkButton } from "@/ui/button";
import { Alert, Badge, Card, CardHeader, PageHeader } from "@/ui/surface";
import { DifferenceBadge } from "../difference";

export const metadata: Metadata = { title: "Fechamento de caixa" };

function Row({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: string }) {
  return (
    <div className="flex justify-between gap-4 py-1.5">
      <dt className={strong ? "font-medium" : "text-text-2"}>{label}</dt>
      <dd className={`tabular ${strong ? "font-semibold" : "font-medium"} ${tone ?? ""}`}>{value}</dd>
    </div>
  );
}

export default async function CashSessionPage({ params }: PageProps<"/app/caixa/[id]">) {
  const { store } = await requireStore("reports.view");
  const { id } = await params;
  const s = await getSession(db, store.id, id);
  if (!s) notFound();

  const [totals, movements, salesList, names] = await Promise.all([
    computeTotals(db, s),
    sessionMovements(db, store.id, s.id),
    sessionSales(db, store.id, s.id),
    userNames(db, [s.openedBy, s.closedBy]),
  ]);
  const closed = s.status === "closed";
  // Num turno fechado vale o esperado gravado no fechamento (estornos posteriores não mudam a conferência).
  const expected = closed ? (s.expectedCents ?? totals.expectedCents) : totals.expectedCents;
  const changedAfter = closed && s.expectedCents !== null && s.expectedCents !== totals.expectedCents;

  return (
    <>
      <div className="mb-4">
        <LinkButton href="/app/caixa" variant="ghost" size="sm">
          <ArrowLeft aria-hidden className="size-4" />
          Caixa
        </LinkButton>
      </div>
      <PageHeader
        title={`Caixa de ${formatDate(s.openedAt)}`}
        description={`Aberto ${formatDateTime(s.openedAt)} por ${names.get(s.openedBy ?? "") ?? "—"}${
          s.closedAt ? ` · fechado ${formatDateTime(s.closedAt)} por ${names.get(s.closedBy ?? "") ?? "—"}` : " · ainda aberto"
        }`}
        action={closed ? <DifferenceBadge cents={s.differenceCents ?? 0} /> : <Badge>Aberto</Badge>}
      />

      {changedAfter ? (
        <div className="mb-4">
          <Alert tone="warning">
            Houve estorno de venda em dinheiro depois do fechamento. Hoje o esperado seria{" "}
            {formatBRL(totals.expectedCents)}.
          </Alert>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Conferência do dinheiro" />
          <dl className="divide-y divide-border">
            <Row label="Troco inicial" value={formatBRL(s.openingCents)} />
            <Row label="Vendas em dinheiro" value={`+ ${formatBRL(totals.cashSales)}`} />
            <Row label="Suprimentos" value={`+ ${formatBRL(totals.suprimentos)}`} />
            <Row label="Sangrias" value={`− ${formatBRL(totals.sangrias)}`} />
            <Row label="Esperado na gaveta" value={formatBRL(expected)} strong />
            {closed ? (
              <>
                <Row label="Contado no fechamento" value={formatBRL(s.countedCents ?? 0)} strong />
                <Row
                  label="Diferença"
                  value={formatBRL(s.differenceCents ?? 0)}
                  strong
                  tone={(s.differenceCents ?? 0) < 0 ? "text-danger" : (s.differenceCents ?? 0) > 0 ? "text-warning" : "text-success"}
                />
              </>
            ) : null}
          </dl>
          {s.closingNotes ? (
            <p className="mt-3 rounded-md bg-surface-2 px-3 py-2 text-sm">Observação: {s.closingNotes}</p>
          ) : null}
        </Card>

        <Card>
          <CardHeader title="Vendas do turno" description={`${totals.salesCount} vendas · ${formatBRL(totals.salesTotal)}`} />
          <dl className="divide-y divide-border">
            {PAYMENT_METHODS.filter((m) => totals.byPayment[m]).map((m) => (
              <Row key={m} label={PAYMENT_LABEL[m]} value={formatBRL(totals.byPayment[m])} />
            ))}
            {totals.salesCount === 0 ? <p className="py-1.5 text-sm text-text-2">Nenhuma venda neste turno.</p> : null}
          </dl>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card flush>
          <div className="px-5 pt-5">
            <CardHeader title="Suprimentos e sangrias" />
          </div>
          {movements.length === 0 ? (
            <p className="px-5 pb-5 text-sm text-text-2">Nenhum movimento.</p>
          ) : (
            <ul className="divide-y divide-border border-t border-border">
              {movements.map((m) => (
                <li key={m.id} className="flex items-center gap-4 px-5 py-3">
                  <span className="tabular w-12 shrink-0 text-sm text-text-2">{formatTime(m.createdAt)}</span>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{m.type === "sangria" ? "Sangria" : "Suprimento"}</p>
                    <p className="truncate text-sm text-text-2">
                      {m.reason} · {m.userName ?? "—"}
                    </p>
                  </div>
                  <span className="tabular font-medium">
                    {m.type === "sangria" ? "− " : "+ "}
                    {formatBRL(m.amountCents)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card flush>
          <div className="px-5 pt-5">
            <CardHeader title="Lista de vendas" />
          </div>
          {salesList.length === 0 ? (
            <p className="px-5 pb-5 text-sm text-text-2">Nenhuma venda.</p>
          ) : (
            <ul className="max-h-96 divide-y divide-border overflow-y-auto border-t border-border">
              {salesList.map((v) => (
                <li key={v.id} className="flex items-center gap-4 px-5 py-2.5 text-sm">
                  <span className="tabular w-12 text-text-2">{formatTime(v.occurredAt)}</span>
                  <span className="flex-1">{PAYMENT_LABEL[v.paymentMethod]}</span>
                  {v.status === "voided" ? <Badge tone="danger">Estornada</Badge> : null}
                  <span className={v.status === "voided" ? "tabular text-text-3 line-through" : "tabular font-medium"}>
                    {formatBRL(v.totalCents)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
