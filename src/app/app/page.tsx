import type { Metadata } from "next";
import {
  ArrowRight,
  CalendarDays,
  Cake,
  Gift,
  Receipt,
  ShoppingBag,
  UserMinus,
  UserPlus,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { addMonths, formatMonth, formatTime, localDay, localMonth } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { SEGMENT_INFO } from "@/lib/segments";
import { appointmentsOfDay } from "@/server/agenda";
import { can } from "@/server/auth/permissions";
import { requireStore } from "@/server/auth/session";
import { countAwaiting } from "@/server/booking";
import { getOpenSession } from "@/server/cash";
import { db } from "@/server/db";
import type { AppointmentStatus, OrderStatus } from "@/server/db/schema";
import { monthResult } from "@/server/finance";
import { countOrdersAwaiting } from "@/server/online-orders";
import { ordersOfDay } from "@/server/orders";
import { dashboard } from "@/server/reports";
import { salesOfDay } from "@/server/sales";
import { buttonClass } from "@/ui/button";
import { Alert, Badge, Card, PageHeader } from "@/ui/surface";
import { AgencyHome } from "./agency-home";
import { Delta, StatTile } from "./report-ui";

export const metadata: Metadata = { title: "Início" };

const APPOINTMENT_LABEL: Partial<Record<AppointmentStatus, string>> = {
  scheduled: "Agendado",
  confirmed: "Confirmado",
};
const ORDER_LABEL: Partial<Record<OrderStatus, string>> = {
  received: "Recebido",
  preparing: "Em preparo",
  ready: "Pronto",
};

/** Resumo do dia e do mês. Cada bloco só aparece para quem tem permissão de ver aquele dado. */
export default async function HomePage() {
  const ctx = await requireStore();
  if (SEGMENT_INFO[ctx.store.segment].flow === "projetos") return <AgencyHome ctx={ctx} />;
  const { user, store, role } = ctx;
  const today = localDay();
  const month = localMonth();
  const agenda = SEGMENT_INFO[store.segment].flow === "agenda";
  const seeTotals = can(role, "reports.view");
  const seeFinance = can(role, "finance.view");
  const seeCash = can(role, "cash.operate");

  const [day, cash, appts, ords, d, fin, awaiting] = await Promise.all([
    salesOfDay(db, store.id, today),
    seeCash ? getOpenSession(db, store.id) : null,
    agenda ? appointmentsOfDay(db, store.id, today) : null,
    agenda ? null : ordersOfDay(db, store.id, today),
    seeTotals ? dashboard(db, store.id, month, { loyaltyTotal: store.loyaltyTotal }) : null,
    seeFinance ? monthResult(db, store.id, month, today) : null,
    agenda ? countAwaiting(db, store.id) : countOrdersAwaiting(db, store.id),
  ]);

  const nextAppts = (appts ?? []).filter(
    (a) => APPOINTMENT_LABEL[a.appointment.status] && notLongPast(a.appointment.startsAt),
  );
  const openOrders = (ords ?? []).filter((o) => ORDER_LABEL[o.order.status]);
  const upcoming = agenda
    ? nextAppts.map((a) => ({
        id: a.appointment.id,
        time: formatTime(a.appointment.startsAt),
        name: a.customerName,
        detail: a.professionalName ?? "",
        status: APPOINTMENT_LABEL[a.appointment.status]!,
      }))
    : openOrders.map((o) => ({
        id: o.order.id,
        time: formatTime(o.order.scheduledFor),
        name: o.customerName,
        detail: o.items.map((i) => `${i.quantity}× ${i.description}`).join(", "),
        status: ORDER_LABEL[o.order.status]!,
      }));

  const date = new Intl.DateTimeFormat("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "America/Sao_Paulo",
  }).format(new Date());
  const prevName = formatMonth(addMonths(month, -1)).split(" ")[0];
  const monthName = formatMonth(month).split(" ")[0];

  const shortcuts: Array<{ href: string; label: string; icon: LucideIcon; show: boolean }> = [
    { href: "/app/balcao", label: "Nova venda", icon: Receipt, show: can(role, "sales.create") },
    agenda
      ? { href: "/app/agenda", label: "Agendar horário", icon: CalendarDays, show: can(role, "agenda.edit") }
      : { href: "/app/pedidos/novo", label: "Novo pedido", icon: ShoppingBag, show: can(role, "orders.edit") },
    { href: "/app/clientes/novo", label: "Novo cliente", icon: UserPlus, show: can(role, "customers.edit") },
    { href: "/app/caixa", label: cash ? "Ver caixa" : "Abrir caixa", icon: Wallet, show: seeCash },
  ];

  return (
    <>
      <PageHeader
        title={`Olá, ${user.name.split(" ")[0]}`}
        description={`${date.charAt(0).toUpperCase() + date.slice(1)} · ${store.name}`}
      />

      {/* Atalhos */}
      <nav aria-label="Atalhos" className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {shortcuts
          .filter((s) => s.show)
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

      {/* Hoje */}
      <Section title="Hoje">
        {awaiting ? (
          <div className="mb-4">
            <Alert tone="warning">
              {awaiting} {awaiting === 1 ? "pedido" : "pedidos"} {agenda ? "de horário " : "pelo link "}esperando a sua resposta.{" "}
              <Link href={agenda ? "/app/agenda" : "/app/pedidos"} className="font-medium underline underline-offset-2">
                {agenda ? "Responder na Agenda" : "Responder em Pedidos"}
              </Link>
            </Alert>
          </div>
        ) : null}
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="grid gap-4 sm:grid-cols-2 lg:col-span-1 lg:grid-cols-1">
            <StatTile
              label="Vendas de hoje"
              value={seeTotals ? formatBRL(day.totalCents) : day.count}
              hint={
                seeTotals
                  ? `${day.count} ${day.count === 1 ? "venda" : "vendas"}`
                  : day.count === 1
                    ? "venda registrada"
                    : "vendas registradas"
              }
            />
            {seeCash ? (
              <StatTile
                label="Caixa"
                value={cash ? "Aberto" : "Fechado"}
                hint={
                  cash ? (
                    `desde ${formatTime(cash.openedAt)}`
                  ) : (
                    <Link href="/app/caixa" className="font-medium text-accent underline-offset-2 hover:underline">
                      Abrir o caixa
                    </Link>
                  )
                }
              />
            ) : null}
          </div>

          <Card flush className="lg:col-span-2">
            <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
              <h3 className="font-semibold">{agenda ? "Próximos horários" : "Pedidos de hoje em aberto"}</h3>
              <Link
                href={agenda ? "/app/agenda" : "/app/pedidos"}
                className="inline-flex items-center gap-1 text-sm font-medium text-text-2 hover:text-text"
              >
                {agenda ? "Abrir agenda" : "Abrir pedidos"}
                <ArrowRight aria-hidden className="size-4" />
              </Link>
            </div>
            {upcoming.length ? (
              <ul className="divide-y divide-border">
                {upcoming.slice(0, 5).map((u) => (
                  <li key={u.id} className="flex items-center gap-4 px-5 py-3">
                    <span className="w-12 shrink-0 font-semibold tabular-nums">{u.time}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{u.name}</span>
                      {u.detail ? <span className="block truncate text-sm text-text-2">{u.detail}</span> : null}
                    </span>
                    <Badge>{u.status}</Badge>
                  </li>
                ))}
                {upcoming.length > 5 ? (
                  <li className="px-5 py-3 text-sm text-text-2">
                    e mais {upcoming.length - 5} {agenda ? "horários" : "pedidos"} hoje.
                  </li>
                ) : null}
              </ul>
            ) : (
              <p className="px-5 py-6 text-sm text-text-2">
                {agenda ? "Nenhum horário pela frente hoje." : "Nenhum pedido em aberto para hoje."}
              </p>
            )}
          </Card>
        </div>
      </Section>

      {/* Mês */}
      {d ? (
        <Section title={`Mês de ${monthName}`} link={{ href: "/app/painel", label: "Ver painel completo" }}>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatTile
              label="Faturamento até agora"
              value={formatBRL(d.current.revenueCents)}
              hint={
                <Delta
                  current={d.current.revenueCents}
                  previous={d.previous.revenueCents}
                  label={`vs. ${prevName}`}
                  empty="Sem base para comparar."
                />
              }
            />
            <StatTile label="Vendas" value={d.current.count} hint={<Delta current={d.current.count} previous={d.previous.count} label="" />} />
            <StatTile label="Ticket médio" value={formatBRL(d.current.ticketCents)} />
            <StatTile label="Clientes atendidos" value={d.current.customers} hint={`${d.customers.newCount} novos no mês`} />
          </div>

          <div className="mt-4 grid gap-3 lg:grid-cols-3">
            <CountLink href="/app/painel#clientes" icon={Gift} label="Brinde liberado" count={d.customers.cardsComplete.length} />
            <CountLink href="/app/painel#clientes" icon={UserMinus} label="Clientes sumidos" count={d.customers.lapsed.length} />
            <CountLink href="/app/painel#clientes" icon={Cake} label={`Aniversariantes de ${monthName}`} count={d.customers.birthdays.length} />
          </div>
        </Section>
      ) : null}

      {/* Finanças */}
      {fin ? (
        <Section title="Finanças do mês" link={{ href: "/app/financas", label: "Abrir finanças" }}>
          {fin.overdueCount ? (
            <div className="mb-4">
              <Alert tone="danger">
                {fin.overdueCount === 1 ? "1 conta vencida" : `${fin.overdueCount} contas vencidas`} sem pagamento:{" "}
                {formatBRL(fin.overdueCents)}.{" "}
                <Link href="/app/financas" className="font-medium underline underline-offset-2">
                  Ver contas
                </Link>
              </Alert>
            </div>
          ) : null}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
            <StatTile label="Despesas do mês" value={formatBRL(fin.expensesCents)} hint={`${formatBRL(fin.paidCents)} já pagos`} />
            <StatTile label="A pagar" value={formatBRL(fin.openCents)} />
            <StatTile
              label="Resultado até agora"
              value={
                <span className={fin.resultCents < 0 ? "text-danger" : undefined}>{formatBRL(fin.resultCents)}</span>
              }
              hint="Faturamento menos despesas do mês"
            />
          </div>
        </Section>
      ) : null}
    </>
  );
}

/** Horário que ainda não passou (com 30 min de tolerância para quem está atrasado ou em atendimento). */
function notLongPast(at: Date) {
  return at.getTime() >= Date.now() - 30 * 60_000;
}

function Section({
  title,
  link,
  children,
}: {
  title: string;
  link?: { href: string; label: string };
  children: ReactNode;
}) {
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

function CountLink({ href, icon: Icon, label, count }: { href: string; icon: LucideIcon; label: string; count: number }) {
  return (
    <Link
      href={href}
      className="flex items-center gap-3 rounded-lg border border-border bg-surface px-4 py-3 shadow-card transition-colors hover:bg-surface-2"
    >
      <Icon aria-hidden className="size-[18px] text-text-2" strokeWidth={1.75} />
      <span className="flex-1 text-[15px]">{label}</span>
      <span className="text-lg font-semibold tabular-nums">{count}</span>
    </Link>
  );
}
