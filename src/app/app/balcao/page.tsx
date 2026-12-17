import type { Metadata } from "next";
import Link from "next/link";
import { getOpenSession } from "@/server/cash";
import { listProfessionals } from "@/server/team";
import { formatTime, localDay } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { PAYMENT_LABEL } from "@/lib/payments";
import { listServices } from "@/server/catalog";
import { phoneFor } from "@/server/auth/actor";
import { can } from "@/server/auth/permissions";
import { requireStore } from "@/server/auth/session";
import { getCustomer } from "@/server/customers";
import { db } from "@/server/db";
import type { PaymentMethod } from "@/server/db/schema";
import { salesOfDay } from "@/server/sales";
import { Alert, Badge, Card, CardHeader, EmptyState, PageHeader } from "@/ui/surface";
import { Counter } from "../counter";
import { VoidSaleButton } from "../void-sale-button";

export const metadata: Metadata = { title: "Balcão" };

export default async function BalcaoPage({ searchParams }: PageProps<"/app/balcao">) {
  const { store, role } = await requireStore("sales.create");
  const sp = await searchParams;
  const preselect = typeof sp.cliente === "string" && can(role, "customers.view")
    ? await getCustomer(db, store.id, sp.cliente)
    : null;
  const [services, today, cash, team] = await Promise.all([
    listServices(db, store.id),
    salesOfDay(db, store.id, localDay()),
    getOpenSession(db, store.id),
    listProfessionals(db, store.id),
  ]);
  const canVoid = can(role, "sales.refund");
  const showTotals = can(role, "reports.view");

  const date = new Intl.DateTimeFormat("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "America/Sao_Paulo",
  }).format(new Date());

  return (
    <>
      <PageHeader title="Balcão" description={date.charAt(0).toUpperCase() + date.slice(1)} />

      {!cash && can(role, "cash.operate") ? (
        <div className="mb-6">
          <Alert tone="warning">
            O caixa está fechado. As vendas entram no faturamento, mas não na conferência do dinheiro.{" "}
            <Link href="/app/caixa" className="font-medium underline underline-offset-2">
              Abrir caixa
            </Link>
          </Alert>
        </div>
      ) : null}

      <Counter
        key={preselect?.id ?? "none"}
        services={services.map((s) => ({ id: s.id, name: s.name, priceCents: s.priceCents }))}
        professionals={team.map((p) => ({ id: p.id, name: p.name }))}
        loyalty={{ enabled: store.loyaltyEnabled, total: store.loyaltyTotal, reward: store.loyaltyReward }}
        canRedeem={can(role, "rewards.redeem")}
        canCreateCustomer={can(role, "customers.edit")}
        canPickCustomer={can(role, "customers.view")}
        initialCustomer={
          preselect
            ? { id: preselect.id, name: preselect.name, phone: phoneFor(role, preselect.phone), stamps: preselect.stamps }
            : null
        }
      />

      <Card flush className="mt-8">
        <div className="flex flex-wrap items-end justify-between gap-4 px-5 pt-5">
          <CardHeader
            title="Vendas de hoje"
            description={`${today.count} ${today.count === 1 ? "venda" : "vendas"}`}
          />
          {showTotals ? (
            <div className="mb-4 text-right">
              <p className="tabular text-xl font-semibold">{formatBRL(today.totalCents)}</p>
              <p className="text-sm text-text-2">
                {Object.entries(today.byPayment)
                  .map(([k, v]) => `${PAYMENT_LABEL[k as PaymentMethod]} ${formatBRL(v)}`)
                  .join(" · ") || "Nenhum valor ainda"}
              </p>
            </div>
          ) : null}
        </div>
        {today.sales.length === 0 ? (
          <EmptyState title="Nenhuma venda hoje">As vendas registradas aparecem aqui.</EmptyState>
        ) : (
          <ul className="divide-y divide-border border-t border-border">
            {today.sales.map((s) => {
              const voided = s.status === "voided";
              const what = s.items.map((i) => (i.quantity > 1 ? `${i.quantity}× ${i.description}` : i.description)).join(", ");
              return (
                <li key={s.id} className="flex items-center gap-4 px-5 py-3">
                  <span className="tabular w-12 shrink-0 text-sm text-text-2">{formatTime(s.occurredAt)}</span>
                  <div className="min-w-0 flex-1">
                    <p className={voided ? "truncate text-text-3 line-through" : "truncate font-medium"}>{what}</p>
                    <p className="truncate text-sm text-text-2">
                      {s.customerName ?? "Sem cliente"} · {PAYMENT_LABEL[s.paymentMethod]}
                      {voided && s.voidReason ? ` · Estorno: ${s.voidReason}` : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    {voided ? <Badge tone="danger">Estornada</Badge> : null}
                    <span className={voided ? "tabular text-text-3 line-through" : "tabular font-medium"}>
                      {formatBRL(s.totalCents)}
                    </span>
                    {canVoid && !voided ? <VoidSaleButton saleId={s.id} summary={`${what} · ${formatBRL(s.totalCents)}`} /> : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
