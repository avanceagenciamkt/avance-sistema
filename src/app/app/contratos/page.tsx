import { Plus, Repeat } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { formatDate, formatMonth, isMonth, localDay, localMonth } from "@/lib/dates";
import { CONTRACT_STATUS } from "@/lib/agency-labels";
import { formatBRL } from "@/lib/money";
import { SEGMENT_INFO } from "@/lib/segments";
import { can } from "@/server/auth/permissions";
import { requireStore } from "@/server/auth/session";
import { billingOverview, listContracts, syncContracts } from "@/server/contracts";
import { db } from "@/server/db";
import { LinkButton } from "@/ui/button";
import { Badge, Card, CardHeader, EmptyState, PageHeader } from "@/ui/surface";
import { MonthNav, StatTile } from "../report-ui";
import { ChargeList } from "./charges";

export const metadata: Metadata = { title: "Contratos" };

export default async function ContractsPage({ searchParams }: PageProps<"/app/contratos">) {
  const { store, role } = await requireStore("reports.view");
  if (SEGMENT_INFO[store.segment].flow !== "projetos") redirect("/app");
  const sp = await searchParams;
  const month = isMonth(sp.mes) ? sp.mes : localMonth();
  const today = localDay();
  await syncContracts(db, store.id, today);
  const [b, list] = await Promise.all([billingOverview(db, store.id, month, today), listContracts(db, store.id)]);
  const pending = b.expectedCents - b.receivedCents;
  const canEdit = can(role, "contracts.edit");

  return (
    <>
      <PageHeader
        title="Contratos"
        description="Pacotes mensais: cada mês vira um projeto com as entregas do pacote, e a mensalidade aparece aqui para cobrar."
        action={
          canEdit ? (
            <LinkButton href="/app/contratos/novo">
              <Plus aria-hidden className="size-[18px]" />
              Novo contrato
            </LinkButton>
          ) : null
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label="Receita recorrente (mês)" value={formatBRL(b.mrrCents)} hint={`${b.activeCount} contrato(s) ativo(s)`} />
        <StatTile label={`Recebido em ${formatMonth(month).split(" ")[0]}`} value={formatBRL(b.receivedCents)} hint={`de ${formatBRL(b.expectedCents)} previstos`} />
        <StatTile label="Falta receber no mês" value={formatBRL(Math.max(pending, 0))} />
        <StatTile
          label="Em atraso"
          value={<span className={b.overdueCents ? "text-danger" : undefined}>{formatBRL(b.overdueCents)}</span>}
          hint="Todos os meses"
        />
      </div>

      <Card flush className="mb-6">
        <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5">
          <CardHeader title="Cobranças" description="Mensalidades com vencimento no mês, mais as atrasadas de meses anteriores." />
          <MonthNav basePath="/app/contratos" month={month} />
        </div>
        <ChargeList charges={b.charges} storeName={store.name} canReceive={can(role, "sales.create")} />
      </Card>

      <Card flush>
        <div className="px-5 pt-5">
          <CardHeader title="Contratos" />
        </div>
        {list.length === 0 ? (
          <EmptyState icon={<Repeat />} title="Nenhum contrato ainda">
            Cadastre um pacote mensal, como gestão de redes sociais com reels e posts todo mês.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-border border-t border-border">
            {list.map((r) => {
              const c = r.contract;
              const st = CONTRACT_STATUS[c.status];
              return (
                <li key={c.id}>
                  <Link href={`/app/contratos/${c.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 hover:bg-surface-2">
                    <div className="min-w-48 flex-1">
                      <p className="font-medium">{r.customerName}</p>
                      <p className="text-sm text-text-2">
                        {c.title} · {r.items.map((i) => (i.quantity > 1 ? `${i.quantity} ${i.title}` : i.title)).join(", ")}
                      </p>
                    </div>
                    <span className="text-sm text-text-2">
                      {c.status === "active" && r.nextStart ? `Próximo mês em ${formatDate(r.nextStart)}` : c.endDate ? `Até ${formatDate(c.endDate)}` : ""}
                    </span>
                    {r.openCents > 0 ? <span className="text-sm font-medium text-danger">{formatBRL(r.openCents)} em aberto</span> : null}
                    <Badge tone={st.tone}>{st.label}</Badge>
                    <span className="tabular whitespace-nowrap text-right font-semibold">{formatBRL(c.monthlyCents)}/mês</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
