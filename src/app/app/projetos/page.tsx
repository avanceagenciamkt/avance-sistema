import type { Metadata } from "next";
import { FolderKanban, Plus } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { formatDate, localDay, localMonth } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { SEGMENT_INFO } from "@/lib/segments";
import { cn } from "@/lib/cn";
import { deadlineMetrics, listProjects, punctuality } from "@/server/agency";
import { can } from "@/server/auth/permissions";
import { requireStore } from "@/server/auth/session";
import { syncContracts } from "@/server/contracts";
import { db } from "@/server/db";
import { LinkButton } from "@/ui/button";
import { Badge, Card, EmptyState, PageHeader } from "@/ui/surface";
import { StatTile } from "../report-ui";
import { DueBadge, Progress } from "./due";

export const metadata: Metadata = { title: "Projetos" };

const STATUS = {
  active: { label: "Em andamento", tone: "info" },
  paused: { label: "Pausado", tone: "warning" },
  done: { label: "Concluído", tone: "success" },
  canceled: { label: "Cancelado", tone: "danger" },
} as const;

export default async function ProjectsPage({ searchParams }: PageProps<"/app/projetos">) {
  const { store, role } = await requireStore("projects.edit");
  if (SEGMENT_INFO[store.segment].flow !== "projetos") redirect("/app");
  const closed = (await searchParams).ver === "encerrados";
  const seeMoney = can(role, "reports.view");
  const today = localDay();
  await syncContracts(db, store.id, today);
  const [rows, m] = await Promise.all([
    listProjects(db, store.id, { status: closed ? "closed" : "open" }),
    deadlineMetrics(db, store.id, localMonth(), today),
  ]);

  return (
    <>
      <PageHeader
        title="Projetos"
        description="Cada projeto reúne as entregas de um cliente, com as etapas, quem faz e o prazo de cada uma."
        action={
          <LinkButton href="/app/projetos/novo">
            <Plus aria-hidden className="size-[18px]" />
            Novo projeto
          </LinkButton>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile
          label="Entregas no prazo (mês)"
          value={m.onTimeRate === null ? "—" : `${Math.round(m.onTimeRate * 100)}%`}
          hint={m.deliveredCount ? `${m.onTimeCount} de ${m.deliveredCount} entregues` : "Nenhuma entrega no mês ainda"}
        />
        <StatTile
          label="Entregas atrasadas"
          value={<span className={m.lateDeliverables ? "text-danger" : undefined}>{m.lateDeliverables}</span>}
          hint={`${m.openCount} em aberto`}
        />
        <StatTile label="Vencem em 7 dias" value={m.dueThisWeek} />
        <StatTile
          label="Etapas atrasadas"
          value={<span className={m.lateSteps ? "text-danger" : undefined}>{m.lateSteps}</span>}
          hint={
            <Link href="/app/prazos" className="font-medium text-accent hover:underline">
              Ver prazos
            </Link>
          }
        />
      </div>

      <nav aria-label="Filtro" className="mb-4 flex gap-2">
        {[
          { href: "/app/projetos", label: "Em andamento", active: !closed },
          { href: "/app/projetos?ver=encerrados", label: "Encerrados", active: closed },
        ].map((t) => (
          <Link
            key={t.href}
            href={t.href}
            aria-current={t.active ? "page" : undefined}
            className={cn(
              "rounded-full px-3.5 py-1.5 text-sm font-medium",
              t.active ? "bg-text text-surface" : "bg-surface-2 text-text-2 hover:text-text",
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {rows.length === 0 ? (
        <Card>
          <EmptyState icon={<FolderKanban />} title={closed ? "Nenhum projeto encerrado" : "Nenhum projeto em andamento"}>
            {closed ? null : "Crie um projeto para organizar as entregas de um cliente."}
          </EmptyState>
        </Card>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {rows.map((r) => {
            const p = r.project;
            const st = STATUS[p.status];
            const late = r.lateSteps > 0;
            return (
              <li key={p.id}>
                <Link
                  href={`/app/projetos/${p.id}`}
                  className={cn(
                    "block rounded-lg border bg-surface p-4 shadow-card transition-colors hover:border-border-strong",
                    late ? "border-danger/40" : "border-border",
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{p.title}</p>
                      <p className="truncate text-sm text-text-2">
                        {r.customerName}
                        {p.contractId ? " · mensal" : ""}
                      </p>
                    </div>
                    <Badge tone={st.tone}>{st.label}</Badge>
                  </div>
                  <div className="mt-3">
                    <Progress done={r.stepsDone} total={r.stepsTotal} />
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                    {p.status === "active" || p.status === "paused" ? (
                      r.nextDue ? (
                        <span className="inline-flex items-center gap-2">
                          <span className="text-text-2">Próxima etapa</span>
                          <DueBadge due={r.nextDue} state={punctuality(r.nextDue, null, today)} />
                        </span>
                      ) : (
                        <span className="text-text-2">Sem etapas em aberto</span>
                      )
                    ) : (
                      <span className="text-text-2">Prazo final {formatDate(p.dueDate)}</span>
                    )}
                    {late ? <span className="font-medium text-danger">{r.lateSteps} atrasada(s)</span> : null}
                    {seeMoney ? <span className="tabular font-medium">{formatBRL(p.priceCents)}</span> : null}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
