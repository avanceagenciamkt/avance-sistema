import type { Metadata } from "next";
import { Cake, Gift, MessageCircle, UserMinus } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { addMonths, daysSince, formatDate, formatMonth, isMonth, localDay, localMonth } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { PAYMENT_LABEL } from "@/lib/payments";
import { whatsappLink } from "@/lib/phone";
import { SEGMENT_INFO } from "@/lib/segments";
import { can } from "@/server/auth/permissions";
import { requireStore } from "@/server/auth/session";
import { db } from "@/server/db";
import { appointmentStats, dashboard, LAPSED_DAYS, orderStats } from "@/server/reports";
import { Card, CardHeader, PageHeader } from "@/ui/surface";
import { Delta, MonthNav, RankedBars, StatTile } from "../report-ui";
import { RevenueChart } from "./revenue-chart";

export const metadata: Metadata = { title: "Painel" };

export default async function DashboardPage({ searchParams }: PageProps<"/app/painel">) {
  const { store, role } = await requireStore("reports.view");
  const sp = await searchParams;
  const month = isMonth(sp.mes) ? sp.mes : localMonth();
  const agenda = SEGMENT_INFO[store.segment].flow === "agenda";

  const [d, appts, ords] = await Promise.all([
    dashboard(db, store.id, month, { loyaltyTotal: store.loyaltyTotal }),
    agenda ? appointmentStats(db, store.id, month) : null,
    agenda ? null : orderStats(db, store.id, month),
  ]);
  const canPhone = can(role, "customers.viewPhone");
  const prevName = formatMonth(addMonths(month, -1)).split(" ")[0];
  const cmpLabel = d.previous.partial ? `vs. o mesmo período de ${prevName}` : `vs. ${prevName}`;
  const monthName = formatMonth(month).split(" ")[0];
  const firstName = (n: string) => n.split(" ")[0];

  return (
    <>
      <PageHeader back={{ href: "/app/mais", label: "Mais", mobileOnly: true }} title="Painel" description={store.name} />
      <div className="mb-6">
        <MonthNav basePath="/app/painel" month={month} />
      </div>

      {/* Número principal */}
      <section aria-labelledby="hero" className="mb-6 rounded-lg border border-border bg-surface p-5 shadow-card">
        <p id="hero" className="text-sm text-text-2">
          Faturamento {d.isCurrent ? "até agora" : `de ${monthName}`}
        </p>
        <p className="mt-1 text-5xl font-semibold tracking-tight">{formatBRL(d.current.revenueCents)}</p>
        <div className="mt-2">
          <Delta
            current={d.current.revenueCents}
            previous={d.previous.revenueCents}
            label={cmpLabel}
            empty={`Sem vendas ${d.previous.partial ? "no mesmo período de" : "em"} ${prevName} para comparar.`}
          />
        </div>
      </section>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Vendas" value={d.current.count} hint={<Delta current={d.current.count} previous={d.previous.count} label="" />} />
        <StatTile
          label="Ticket médio"
          value={formatBRL(d.current.ticketCents)}
          hint={<Delta current={d.current.ticketCents} previous={d.previous.ticketCents} label="" />}
        />
        <StatTile label="Clientes atendidos" value={d.current.customers} hint={`${d.customers.newCount} novos no mês`} />
        {appts ? (
          <StatTile
            label="Faltas na agenda"
            value={appts.noShow}
            hint={
              appts.done + appts.noShow
                ? `${Math.round(appts.noShowRate * 100)}% dos horários · ${appts.canceled} cancelados`
                : "Nenhum atendimento ainda"
            }
          />
        ) : ords ? (
          <StatTile label="Pedidos entregues" value={ords.done} hint={`${ords.canceled} cancelados`} />
        ) : null}
      </div>

      <Card className="mb-6">
        <CardHeader title="Faturamento por dia" description="Vendas concluídas; estornos não entram." />
        <RevenueChart days={d.byDay} today={d.isCurrent ? localDay() : null} />
      </Card>

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Formas de pagamento" />
          <RankedBars
            rows={d.byPayment.map((p) => ({ key: p.method, label: PAYMENT_LABEL[p.method], value: p.revenueCents }))}
            empty="Nenhuma venda no mês."
          />
        </Card>
        <Card>
          <CardHeader title={agenda ? "Serviços mais vendidos" : "Produtos mais vendidos"} />
          <RankedBars
            rows={d.topItems.map((t) => ({ key: t.description, label: t.description, note: `${t.quantity}×`, value: t.totalCents }))}
            empty="Nenhuma venda no mês."
          />
        </Card>
        {agenda ? (
          <Card>
            <CardHeader title="Por profissional" description="Vendas em que o profissional foi informado." />
            <RankedBars
              rows={d.byProfessional.map((p) => ({
                key: p.id,
                label: p.name,
                note: `${p.count} ${p.count === 1 ? "venda" : "vendas"}`,
                value: p.revenueCents,
              }))}
              empty="Nenhuma venda com profissional no mês."
            />
          </Card>
        ) : null}
      </div>

      <h2 id="clientes" className="mb-3 scroll-mt-20 text-lg font-semibold">Clientes para chamar</h2>
      <div className="grid gap-6 lg:grid-cols-3">
        <PeopleCard
          icon={<Gift aria-hidden className="size-4" />}
          title="Brinde liberado"
          description="Cartão completo, falta entregar."
          empty="Ninguém com cartão completo."
          people={d.customers.cardsComplete.map((c) => ({
            id: c.id,
            name: c.name,
            detail: `${c.stamps} carimbos`,
            phone: canPhone && c.marketingConsent ? c.phone : null,
            message: `Olá, ${firstName(c.name)}! Seu cartão fidelidade na ${store.name} está completo: ${store.loyaltyReward} esperando por você.`,
          }))}
        />
        <PeopleCard
          icon={<UserMinus aria-hidden className="size-4" />}
          title={`Sumidos há mais de ${LAPSED_DAYS} dias`}
          description="Os mais recentes primeiro: mais fáceis de trazer de volta."
          empty="Ninguém sumido. Ótimo sinal."
          people={d.customers.lapsed.map((c) => ({
            id: c.id,
            name: c.name,
            detail: `há ${daysSince(c.lastVisitAt!)} dias`,
            phone: canPhone && c.marketingConsent ? c.phone : null,
            message: `Olá, ${firstName(c.name)}! Sentimos sua falta na ${store.name}. Que tal voltar essa semana?`,
          }))}
        />
        <PeopleCard
          icon={<Cake aria-hidden className="size-4" />}
          title={`Aniversariantes de ${monthName}`}
          empty="Nenhum aniversariante cadastrado."
          people={d.customers.birthdays.map((c) => ({
            id: c.id,
            name: c.name,
            detail: formatDate(c.birthday!).slice(0, 5),
            phone: canPhone && c.marketingConsent ? c.phone : null,
            message: `Feliz aniversário, ${firstName(c.name)}! Um abraço de toda a equipe da ${store.name}.`,
          }))}
        />
      </div>
      <p className="mt-3 text-xs text-text-3">
        O botão do WhatsApp só aparece para quem aceitou receber mensagens da loja (marcado na ficha do cliente).
      </p>
    </>
  );
}

function PeopleCard({
  icon,
  title,
  description,
  empty,
  people,
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  empty: string;
  people: Array<{ id: string; name: string; detail: string; phone: string | null; message: string }>;
}) {
  return (
    <Card flush>
      <div className="border-b border-border px-5 py-4">
        <h3 className="flex items-center gap-2 font-semibold">
          <span className="text-text-2">{icon}</span>
          {title}
        </h3>
        {description ? <p className="mt-0.5 text-sm text-text-2">{description}</p> : null}
      </div>
      {people.length ? (
        <ul className="divide-y divide-border">
          {people.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-5 py-2.5">
              <Link href={`/app/clientes/${p.id}`} className="min-w-0 flex-1 hover:underline">
                <span className="block truncate font-medium">{p.name}</span>
                <span className="block text-sm text-text-2">{p.detail}</span>
              </Link>
              {p.phone ? (
                <a
                  href={whatsappLink(p.phone, p.message)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Mandar mensagem para ${p.name} pelo WhatsApp`}
                  className="grid size-9 shrink-0 place-items-center rounded-md border border-border-strong text-text-2 hover:bg-surface-2"
                >
                  <MessageCircle aria-hidden className="size-4" />
                </a>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-5 py-4 text-sm text-text-2">{empty}</p>
      )}
    </Card>
  );
}
