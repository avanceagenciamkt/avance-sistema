import type { Metadata } from "next";
import Link from "next/link";
import { formatMonth, isMonth, localDay, localMonth } from "@/lib/dates";
import { EXPENSE_LABEL } from "@/lib/expenses";
import { formatBRL } from "@/lib/money";
import { SEGMENT_INFO } from "@/lib/segments";
import { requireStore } from "@/server/auth/session";
import { db } from "@/server/db";
import type { ExpenseCategory } from "@/server/db/schema";
import { commissions, monthResult } from "@/server/finance";
import { pendingPayouts } from "@/server/agency";
import { PayoutTable } from "./payouts";
import { Alert, Card, CardHeader, PageHeader } from "@/ui/surface";
import { MonthNav, RankedBars, StatTile } from "../report-ui";
import { CommissionTable, ExpenseList, NewExpenseButton } from "./finance-client";

export const metadata: Metadata = { title: "Finanças" };

export default async function FinancePage({ searchParams }: PageProps<"/app/financas">) {
  const { store } = await requireStore("finance.view");
  const sp = await searchParams;
  const month = isMonth(sp.mes) ? sp.mes : localMonth();
  const today = localDay();
  const agenda = SEGMENT_INFO[store.segment].flow === "agenda";
  const agency = SEGMENT_INFO[store.segment].flow === "projetos";

  const [r, team, payouts] = await Promise.all([
    monthResult(db, store.id, month, today),
    agenda ? commissions(db, store.id, month) : Promise.resolve([]),
    agency ? pendingPayouts(db, store.id) : Promise.resolve([]),
  ]);
  const monthName = formatMonth(month).split(" ")[0];
  const positive = r.resultCents >= 0;
  const defaultDue = month === localMonth() ? today : `${month}-05`;

  return (
    <>
      <PageHeader back={{ href: "/app/mais", label: "Mais", mobileOnly: true }} title="Finanças" description={store.name} action={<NewExpenseButton defaultDue={defaultDue} />} />
      <div className="mb-6">
        <MonthNav basePath="/app/financas" month={month} />
      </div>

      {r.overdueCount ? (
        <div className="mb-4">
          <Alert tone="warning">
            {r.overdueCount === 1 ? "1 conta vencida" : `${r.overdueCount} contas vencidas`} neste mês, somando{" "}
            {formatBRL(r.overdueCents)}.
          </Alert>
        </div>
      ) : null}

      <section aria-labelledby="result" className="mb-6 rounded-lg border border-border bg-surface p-5 shadow-card">
        <p id="result" className="text-sm text-text-2">
          Resultado de {monthName} · {positive ? "sobrou" : "faltou"}
        </p>
        <p className="mt-1 text-5xl font-semibold tracking-tight">
          {positive ? "" : "−"}
          {formatBRL(Math.abs(r.resultCents))}
        </p>
        <p className="mt-2 text-sm text-text-2">
          Faturamento {formatBRL(r.revenueCents)} menos despesas do mês {formatBRL(r.expensesCents)} (pagas ou não).
        </p>
      </section>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Faturamento" value={formatBRL(r.revenueCents)} hint="Vendas concluídas" />
        <StatTile label="Despesas do mês" value={formatBRL(r.expensesCents)} hint={`${r.expenses.length} ${r.expenses.length === 1 ? "lançamento" : "lançamentos"}`} />
        <StatTile label="Já pago" value={formatBRL(r.paidCents)} />
        <StatTile
          label="A pagar"
          value={formatBRL(r.openCents)}
          hint={r.overdueCents ? `${formatBRL(r.overdueCents)} vencidos` : "Nada vencido"}
        />
      </div>

      <div className="mb-6 grid items-start gap-6 lg:grid-cols-[1fr_340px]">
        <Card flush>
          <div className="px-5 pt-5">
            <CardHeader title="Contas do mês" description="Pelo dia do vencimento." />
          </div>
          <ExpenseList
            today={today}
            expenses={r.expenses.map((e) => ({
              id: e.id,
              description: e.description,
              category: e.category,
              categoryLabel: EXPENSE_LABEL[e.category as ExpenseCategory],
              amountCents: e.amountCents,
              dueDate: e.dueDate,
              paidOn: e.paidOn,
            }))}
          />
        </Card>
        <Card>
          <CardHeader title="Por categoria" />
          <RankedBars
            rows={r.byCategory.map((c) => ({
              key: c.category,
              label: EXPENSE_LABEL[c.category as ExpenseCategory],
              value: c.amountCents,
            }))}
            empty="Nenhuma despesa no mês."
          />
        </Card>
      </div>

      {agency ? (
        <Card flush>
          <div className="px-5 pt-5">
            <CardHeader
              title="Repasses a profissionais"
              description="Etapas concluídas com valor por trabalho entregue, ainda não lançadas."
            />
          </div>
          <PayoutTable rows={payouts} />
        </Card>
      ) : null}

      {agenda ? (
        <Card flush>
          <div className="px-5 pt-5">
            <CardHeader
              title="Comissões"
              description={
                <>
                  Percentual sobre as vendas de cada profissional. Defina o percentual em{" "}
                  <Link href="/app/ajustes" className="font-medium text-accent hover:underline">
                    Ajustes
                  </Link>
                  .
                </>
              }
            />
          </div>
          <CommissionTable
            month={month}
            rows={team.map((c) => ({
              professionalId: c.professionalId,
              name: c.name,
              percent: c.percent,
              salesCount: c.salesCount,
              salesCents: c.salesCents,
              commissionCents: c.commissionCents,
              launched: c.expense ? { paid: !!c.expense.paidOn, amountCents: c.expense.amountCents } : null,
            }))}
          />
        </Card>
      ) : null}
    </>
  );
}
