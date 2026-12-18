import { ArrowRight, CalendarClock, FolderPlus, Handshake, Repeat, UserPlus, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { LEAD_STAGE_INFO } from "@/lib/agency-labels";
import { formatDate, formatMonth, localDay, localMonth } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { deadlineMetrics, openSteps, punctuality } from "@/server/agency";
import { can } from "@/server/auth/permissions";
import type { StoreContext } from "@/server/auth/session";
import { billingOverview, syncContracts } from "@/server/contracts";
import { crmMetrics, followUps } from "@/server/crm";
import { db } from "@/server/db";
import { monthResult } from "@/server/finance";
import { dashboard } from "@/server/reports";
import { buttonClass } from "@/ui/button";
import { Alert, Card, PageHeader } from "@/ui/surface";
import { DueBadge } from "./projetos/due";
import { StatTile } from "./report-ui";

/** Início da agência: a fila do dia, os retornos do CRM e os números do mês. */
export async function AgencyHome({ ctx }: { ctx: StoreContext }) {
  const { user, store, role, professionalId } = ctx;
  const today = localDay();
  const month = localMonth();
  const seeTotals = can(role, "reports.view");
  const seeFinance = can(role, "finance.view");

  // Gera os meses de contrato que começam agora, para a produção já aparecer na fila.
  await syncContracts(db, store.id, today);
  const [m, queue, crm, calls, d, fin, bill] = await Promise.all([
    deadlineMetrics(db, store.id, month, today),
    // Equipe ligada a um profissional vê a própria fila; quem gerencia vê a de todos.
    openSteps(db, store.id, { until: today, professionalId: professionalId && role === "staff" ? professionalId : undefined }),
    crmMetrics(db, store.id, today),
    followUps(db, store.id, today),
    seeTotals ? dashboard(db, store.id, month, { loyaltyTotal: store.loyaltyTotal }) : null,
    seeFinance ? monthResult(db, store.id, month, today) : null,
    seeTotals ? billingOverview(db, store.id, month, today) : null,
  ]);
  const lateCharges = bill ? bill.charges.filter((c) => c.status === "late") : [];
  const ready = queue.filter((q) => !q.blocked);
  const personal = Boolean(professionalId && role === "staff");
  // Na visão pessoal, o aviso conta só as etapas atrasadas da própria pessoa.
  const lateSteps = personal ? queue.filter((q) => q.step.dueDate < today).length : m.lateSteps;

  const date = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Sao_Paulo" }).format(new Date());
  const shortcuts: Array<{ href: string; label: string; icon: LucideIcon; show: boolean }> = [
    { href: "/app/projetos/novo", label: "Novo projeto", icon: FolderPlus, show: can(role, "projects.edit") },
    { href: "/app/contratos/novo", label: "Novo contrato", icon: Repeat, show: can(role, "contracts.edit") },
    { href: "/app/crm", label: "Novo lead", icon: Handshake, show: can(role, "crm.edit") },
    { href: "/app/prazos", label: "Ver prazos", icon: CalendarClock, show: can(role, "projects.edit") },
    { href: "/app/clientes/novo", label: "Novo cliente", icon: UserPlus, show: can(role, "customers.edit") },
  ];

  return (
    <>
      <PageHeader title={`Olá, ${user.name.split(" ")[0]}`} description={`${date.charAt(0).toUpperCase() + date.slice(1)} · ${store.name}`} />

      <nav aria-label="Atalhos" className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {shortcuts
          .filter((s) => s.show)
          .slice(0, 4)
          .map((s) => (
            <Link
              key={s.href}
              href={s.href}
              className="flex items-center gap-3 rounded-lg border border-border bg-surface px-4 py-3.5 font-medium shadow-card transition-colors hover:border-border-strong hover:bg-surface-2"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-md bg-accent-soft text-accent">
                <s.icon aria-hidden className="size-[18px]" strokeWidth={1.75} />
              </span>
              {s.label}
            </Link>
          ))}
      </nav>

      <Section title="Hoje">
        {lateSteps ? (
          <div className="mb-4">
            <Alert tone="danger">
              {personal ? "Você tem " : ""}
              {lateSteps === 1 ? "1 etapa atrasada" : `${lateSteps} etapas atrasadas`}.{" "}
              <Link href="/app/prazos" className="font-medium underline underline-offset-2">
                Ver na fila de prazos
              </Link>
            </Alert>
          </div>
        ) : null}
        {lateCharges.length ? (
          <div className="mb-4">
            <Alert tone="warning">
              {lateCharges.length === 1 ? "1 mensalidade atrasada" : `${lateCharges.length} mensalidades atrasadas`}, somando{" "}
              {formatBRL(lateCharges.reduce((n, c) => n + c.priceCents - c.receivedCents, 0))}.{" "}
              <Link href="/app/contratos" className="font-medium underline underline-offset-2">
                Ver cobranças
              </Link>
            </Alert>
          </div>
        ) : null}
        <div className="grid gap-4 lg:grid-cols-2">
          <Card flush>
            <ListHeader title={personal ? "Minha fila de hoje" : "Fila de hoje"} href="/app/prazos" link="Todos os prazos" />
            {ready.length ? (
              <ul className="divide-y divide-border">
                {ready.slice(0, 6).map((q) => (
                  <li key={q.step.id}>
                    <Link href={`/app/projetos/${q.projectId}`} className="flex items-center gap-3 px-5 py-3 hover:bg-surface-2">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{q.step.name}</span>
                        <span className="block truncate text-sm text-text-2">
                          {q.deliverableTitle} · {q.customerName} · {q.professionalName ?? "sem responsável"}
                        </span>
                      </span>
                      <DueBadge due={q.step.dueDate} state={punctuality(q.step.dueDate, null, today)} />
                    </Link>
                  </li>
                ))}
                {ready.length > 6 ? <li className="px-5 py-3 text-sm text-text-2">e mais {ready.length - 6} etapas.</li> : null}
              </ul>
            ) : (
              <p className="px-5 py-6 text-sm text-text-2">Nada vencendo hoje. Bom momento para adiantar a semana.</p>
            )}
          </Card>

          <Card flush>
            <ListHeader title="Retornos do CRM" href="/app/crm" link="Abrir CRM" />
            {calls.length ? (
              <ul className="divide-y divide-border">
                {calls.slice(0, 6).map((l) => (
                  <li key={l.id}>
                    <Link href={`/app/crm/${l.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-surface-2">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{l.company || l.name}</span>
                        <span className="block truncate text-sm text-text-2">
                          {LEAD_STAGE_INFO[l.stage].label} · {l.nextAction || "retomar contato"}
                        </span>
                      </span>
                      <span className={l.nextActionDate! < today ? "text-sm font-medium text-danger" : "text-sm text-text-2"}>
                        {l.nextActionDate! < today ? `Atrasado (${formatDate(l.nextActionDate!).slice(0, 5)})` : "Hoje"}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-6 text-sm text-text-2">
                Nenhum retorno marcado para hoje.
                {crm.withoutNextStep ? ` ${crm.withoutNextStep} lead(s) sem próximo passo.` : ""}
              </p>
            )}
          </Card>
        </div>
      </Section>

      <Section title={`Mês de ${formatMonth(month).split(" ")[0]}`} link={seeTotals ? { href: "/app/painel", label: "Ver painel" } : undefined}>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatTile
            label="Entregas no prazo"
            value={m.onTimeRate === null ? "—" : `${Math.round(m.onTimeRate * 100)}%`}
            hint={m.deliveredCount ? `${m.onTimeCount} de ${m.deliveredCount} entregues` : "Nenhuma entrega no mês ainda"}
          />
          <StatTile label="Entregas na semana" value={m.dueThisWeek} hint={`${m.openCount} em aberto`} />
          {d ? <StatTile label="Recebido no mês" value={formatBRL(d.current.revenueCents)} hint={`${d.current.count} recebimento(s)`} /> : null}
          <StatTile
            label="Fechamento no CRM"
            value={crm.winRate === null ? "—" : `${Math.round(crm.winRate * 100)}%`}
            hint={seeTotals ? `${formatBRL(crm.pipelineCents)}/mês em negociação` : `${crm.openCount} lead(s) em aberto`}
          />
        </div>
        {bill && bill.activeCount ? (
          <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-3">
            <StatTile label="Receita recorrente" value={formatBRL(bill.mrrCents)} hint={`${bill.activeCount} contrato(s) ativo(s)`} />
            <StatTile label="Mensalidades recebidas" value={formatBRL(bill.receivedCents)} hint={`de ${formatBRL(bill.expectedCents)} no mês`} />
            <StatTile
              label="Mensalidades em atraso"
              value={<span className={bill.overdueCents ? "text-danger" : undefined}>{formatBRL(bill.overdueCents)}</span>}
              hint={
                <Link href="/app/contratos" className="font-medium text-accent hover:underline">
                  Ver cobranças
                </Link>
              }
            />
          </div>
        ) : null}
        {fin ? (
          <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-3">
            <StatTile label="Despesas do mês" value={formatBRL(fin.expensesCents)} hint={`${formatBRL(fin.paidCents)} já pagos`} />
            <StatTile label="A pagar" value={formatBRL(fin.openCents)} />
            <StatTile
              label="Resultado até agora"
              value={<span className={fin.resultCents < 0 ? "text-danger" : undefined}>{formatBRL(fin.resultCents)}</span>}
              hint="Recebido menos despesas do mês"
            />
          </div>
        ) : null}
      </Section>
    </>
  );
}

function ListHeader({ title, href, link }: { title: string; href: string; link: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
      <h3 className="font-semibold">{title}</h3>
      <Link href={href} className="inline-flex items-center gap-1 text-sm font-medium text-text-2 hover:text-text">
        {link}
        <ArrowRight aria-hidden className="size-4" />
      </Link>
    </div>
  );
}

function Section({ title, link, children }: { title: string; link?: { href: string; label: string }; children: ReactNode }) {
  return (
    <section className="mb-8">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        {link ? (
          <Link href={link.href} className={buttonClass("ghost", "sm")}>
            {link.label}
            <ArrowRight aria-hidden className="size-4" />
          </Link>
        ) : null}
      </div>
      {children}
    </section>
  );
}
