import type { Metadata } from "next";
import { CalendarCheck } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { addDays, localDay, localMonth } from "@/lib/dates";
import { cn } from "@/lib/cn";
import { SEGMENT_INFO } from "@/lib/segments";
import { deadlineMetrics, openSteps, punctuality } from "@/server/agency";
import { requireStore } from "@/server/auth/session";
import { syncContracts } from "@/server/contracts";
import { db } from "@/server/db";
import { listProfessionals } from "@/server/team";
import { Badge, Card, EmptyState, PageHeader } from "@/ui/surface";
import { StatTile } from "../report-ui";
import { DueBadge } from "../projetos/due";
import { StepActions } from "./step-actions";

export const metadata: Metadata = { title: "Prazos" };

/** Fila de trabalho da agência: o que está atrasado, o que vence hoje e o que vem na semana. */
export default async function DeadlinesPage({ searchParams }: PageProps<"/app/prazos">) {
  const { store, role, professionalId: mine } = await requireStore("projects.edit");
  if (SEGMENT_INFO[store.segment].flow !== "projetos") redirect("/app");
  const sp = await searchParams;
  // Quem da equipe está ligado a um profissional abre direto nas próprias tarefas.
  const raw = typeof sp.pro === "string" ? sp.pro : undefined;
  const pro = raw === undefined ? (mine && role === "staff" ? mine : "") : raw === "todos" ? "" : raw;
  const today = localDay();
  await syncContracts(db, store.id, today);
  const [pros, rows, m] = await Promise.all([
    listProfessionals(db, store.id),
    openSteps(db, store.id, { professionalId: pro === "sem" ? null : pro || undefined }),
    deadlineMetrics(db, store.id, localMonth(), today),
  ]);
  const week = addDays(today, 7);
  const groups = [
    { key: "late", title: "Atrasadas", rows: rows.filter((r) => r.step.dueDate < today) },
    { key: "today", title: "Para hoje", rows: rows.filter((r) => r.step.dueDate === today) },
    { key: "week", title: "Próximos 7 dias", rows: rows.filter((r) => r.step.dueDate > today && r.step.dueDate <= week) },
    { key: "later", title: "Depois", rows: rows.filter((r) => r.step.dueDate > week) },
  ];
  const filters = [
    ...(mine ? [{ id: mine, name: "Minhas tarefas" }] : []),
    { id: "", name: "Todos" },
    ...pros.filter((p) => p.id !== mine).map((p) => ({ id: p.id, name: p.name })),
    { id: "sem", name: "Sem responsável" },
  ];

  return (
    <>
      <PageHeader title="Prazos" description="Todas as etapas em aberto dos projetos ativos, por prazo. Conclua direto daqui." />

      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile
          label="No prazo (mês)"
          value={m.onTimeRate === null ? "—" : `${Math.round(m.onTimeRate * 100)}%`}
          hint={m.deliveredCount ? `${m.onTimeCount} de ${m.deliveredCount} entregas` : "Nenhuma entrega no mês ainda"}
        />
        <StatTile label="Etapas atrasadas" value={<span className={m.lateSteps ? "text-danger" : undefined}>{m.lateSteps}</span>} />
        <StatTile label="Etapas para hoje" value={m.stepsToday} />
        <StatTile label="Entregas na semana" value={m.dueThisWeek} hint={`${m.lateDeliverables} entrega(s) atrasada(s)`} />
      </div>

      <nav aria-label="Responsável" className="mb-5 flex flex-wrap gap-2">
        {filters.map((f) => {
          const active = pro === f.id;
          return (
            <Link
              key={f.id || "todos"}
              href={`/app/prazos?pro=${f.id || "todos"}`}
              aria-current={active ? "page" : undefined}
              className={cn(
                "rounded-full px-3.5 py-1.5 text-sm font-medium",
                active ? "bg-text text-surface" : "bg-surface-2 text-text-2 hover:text-text",
              )}
            >
              {f.name}
            </Link>
          );
        })}
      </nav>

      {rows.length === 0 ? (
        <Card>
          <EmptyState icon={<CalendarCheck />} title="Nada em aberto">
            Nenhuma etapa pendente{pro ? " para esse filtro" : ""}.
          </EmptyState>
        </Card>
      ) : (
        <div className="flex flex-col gap-6">
          {groups
            .filter((g) => g.rows.length)
            .map((g) => (
              <section key={g.key} aria-labelledby={`g-${g.key}`}>
                <h2 id={`g-${g.key}`} className={cn("mb-2 flex items-center gap-2 font-semibold", g.key === "late" && "text-danger")}>
                  {g.title}
                  <span className="tabular rounded-full bg-surface-2 px-2 py-0.5 text-xs text-text-2">{g.rows.length}</span>
                </h2>
                <Card flush>
                  <ul className="divide-y divide-border">
                    {g.rows.map((r) => (
                      <li
                        key={r.step.id}
                        className={cn("flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3", r.blocked && "opacity-70")}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-medium">
                            {r.step.name}
                            {r.step.status === "doing" ? (
                              <span className="ml-2">
                                <Badge>Fazendo</Badge>
                              </span>
                            ) : null}
                          </p>
                          <p className="truncate text-sm text-text-2">
                            <Link href={`/app/projetos/${r.projectId}`} className="hover:underline">
                              {r.deliverableTitle} · {r.customerName}
                            </Link>
                            {" · "}
                            {r.professionalName ?? "Sem responsável"}
                            {r.blocked ? " · aguarda a etapa anterior" : ""}
                          </p>
                        </div>
                        <DueBadge due={r.step.dueDate} state={punctuality(r.step.dueDate, null, today)} />
                        <StepActions id={r.step.id} status={r.step.status} name={r.step.name} />
                      </li>
                    ))}
                  </ul>
                </Card>
              </section>
            ))}
        </div>
      )}
    </>
  );
}
