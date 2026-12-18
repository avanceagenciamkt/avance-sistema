import type { Metadata } from "next";
import { CalendarClock } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LEAD_SOURCE_LABEL, LEAD_STAGE_INFO, leadTemperature } from "@/lib/agency-labels";
import { cn } from "@/lib/cn";
import { formatDate, localDay } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { SEGMENT_INFO } from "@/lib/segments";
import { can } from "@/server/auth/permissions";
import { requireStore } from "@/server/auth/session";
import { crmMetrics, leadScore, listLeads } from "@/server/crm";
import { db } from "@/server/db";
import { LEAD_STAGES, type Lead } from "@/server/db/schema";
import { Badge, PageHeader } from "@/ui/surface";
import { StatTile } from "../report-ui";
import { NewLeadButton } from "./new-lead";

export const metadata: Metadata = { title: "CRM" };

export default async function CrmPage() {
  const { store, role } = await requireStore("crm.edit");
  if (SEGMENT_INFO[store.segment].flow !== "projetos") redirect("/app");
  const today = localDay();
  const seeMoney = can(role, "reports.view");
  const [leads, m] = await Promise.all([listLeads(db, store.id), crmMetrics(db, store.id, today)]);
  const openStages = LEAD_STAGES.filter((s) => LEAD_STAGE_INFO[s].open);

  return (
    <>
      <PageHeader
        title="CRM"
        description="Quem entrou em contato e em que ponto está a conversa. Todo lead aberto deve ter um próximo passo com data."
        action={<NewLeadButton today={today} seeMoney={seeMoney} />}
      />

      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label="Leads em aberto" value={m.openCount} hint={m.withoutNextStep ? `${m.withoutNextStep} sem próximo passo` : "Todos com próximo passo"} />
        <StatTile
          label="Retornos para hoje"
          value={<span className={m.followUpsToday ? "text-warning" : undefined}>{m.followUpsToday}</span>}
          hint="Inclui os atrasados"
        />
        {seeMoney ? <StatTile label="Em negociação (por mês)" value={formatBRL(m.pipelineCents)} hint="Soma dos valores estimados" /> : null}
        <StatTile
          label="Taxa de fechamento"
          value={m.winRate === null ? "—" : `${Math.round(m.winRate * 100)}%`}
          hint={`Últimos 90 dias · ${m.wonCount} fechado(s)`}
        />
      </div>

      <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
        <div className="grid min-w-[900px] grid-cols-5 gap-3">
          {openStages.map((stage) => {
            const list = leads.filter((l) => l.stage === stage);
            const total = list.reduce((n, l) => n + l.valueCents, 0);
            return (
              <section key={stage} aria-labelledby={`st-${stage}`} className="flex flex-col gap-2 rounded-lg bg-surface-2/60 p-2.5">
                <header className="px-1 pb-1">
                  <h2 id={`st-${stage}`} className="flex items-center gap-2 text-sm font-semibold">
                    {LEAD_STAGE_INFO[stage].label}
                    <span className="tabular rounded-full bg-surface px-2 py-0.5 text-xs text-text-2">{list.length}</span>
                  </h2>
                  <p className="text-xs text-text-3">
                    {LEAD_STAGE_INFO[stage].hint}
                    {seeMoney && total ? ` · ${formatBRL(total)}` : ""}
                  </p>
                </header>
                {list.map((l) => (
                  <LeadCard key={l.id} lead={l} today={today} seeMoney={seeMoney} />
                ))}
              </section>
            );
          })}
        </div>
      </div>

      <ClosedList leads={leads.filter((l) => !LEAD_STAGE_INFO[l.stage].open)} />
    </>
  );
}

function LeadCard({ lead: l, today, seeMoney }: { lead: Lead; today: string; seeMoney: boolean }) {
  const temp = leadTemperature(leadScore(l));
  const late = l.nextActionDate !== null && l.nextActionDate < today;
  const isToday = l.nextActionDate === today;
  return (
    <Link
      href={`/app/crm/${l.id}`}
      className="block rounded-md border border-border bg-surface p-3 shadow-card transition-colors hover:border-border-strong"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 truncate font-medium">{l.company || l.name}</p>
        <Badge tone={temp.tone}>{temp.label}</Badge>
      </div>
      {l.company ? <p className="truncate text-sm text-text-2">{l.name}</p> : null}
      <p className="mt-1 text-xs text-text-3">
        {LEAD_SOURCE_LABEL[l.source]}
        {seeMoney && l.valueCents ? ` · ${formatBRL(l.valueCents)}/mês` : ""}
      </p>
      {l.nextActionDate ? (
        <p className={cn("mt-2 flex items-center gap-1.5 text-xs", late ? "font-medium text-danger" : isToday ? "font-medium text-warning" : "text-text-2")}>
          <CalendarClock aria-hidden className="size-3.5 shrink-0" />
          <span className="truncate">
            {late ? "Atrasado: " : isToday ? "Hoje: " : `${formatDate(l.nextActionDate).slice(0, 5)}: `}
            {l.nextAction || "retomar contato"}
          </span>
        </p>
      ) : (
        <p className="mt-2 text-xs font-medium text-warning">Sem próximo passo</p>
      )}
    </Link>
  );
}

function ClosedList({ leads }: { leads: Lead[] }) {
  if (!leads.length) return null;
  return (
    <section className="mt-8">
      <h2 className="mb-2 font-semibold">Fechados e perdidos (últimos 60 dias)</h2>
      <ul className="flex flex-wrap gap-2">
        {leads.map((l) => (
          <li key={l.id}>
            <Link
              href={`/app/crm/${l.id}`}
              className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3 py-1.5 text-sm hover:bg-surface-2"
            >
              <Badge tone={l.stage === "ganho" ? "success" : "danger"}>{LEAD_STAGE_INFO[l.stage].label}</Badge>
              {l.company || l.name}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
