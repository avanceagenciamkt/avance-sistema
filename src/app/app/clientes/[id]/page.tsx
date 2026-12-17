import { MessageCircle, Pencil, Receipt } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { formatDate, formatDateTime } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { PAYMENT_LABEL } from "@/lib/payments";
import { whatsappLink } from "@/lib/phone";
import { phoneFor } from "@/server/auth/actor";
import { can } from "@/server/auth/permissions";
import { requireStore } from "@/server/auth/session";
import { customerHistory, getCustomer } from "@/server/customers";
import { db } from "@/server/db";
import { buttonClass, LinkButton } from "@/ui/button";
import { StampCard } from "@/ui/stamp-card";
import { Badge, Card, CardHeader, EmptyState, PageHeader } from "@/ui/surface";
import { RedeemButton } from "../../redeem-button";

export const metadata: Metadata = { title: "Cliente" };

const EVENT_LABEL = { stamp: "Carimbo", redeem: "Brinde resgatado", reversal: "Carimbo devolvido (estorno)" };

export default async function CustomerPage({ params }: PageProps<"/app/clientes/[id]">) {
  const { store, role } = await requireStore("customers.view");
  const { id } = await params;
  const c = await getCustomer(db, store.id, id);
  if (!c) notFound();
  const history = await customerHistory(db, store.id, c.id);
  const done = history.sales.filter((s) => s.status === "completed");
  const spent = done.reduce((n, s) => n + s.totalCents, 0);
  const complete = store.loyaltyEnabled && c.stamps >= store.loyaltyTotal;
  const showPhone = can(role, "customers.viewPhone") && c.phone;

  return (
    <>
      <PageHeader
        back={{ href: "/app/clientes", label: "Clientes" }}
        title={c.name}
        description={[phoneFor(role, c.phone), c.birthday ? `Aniversário ${formatDate(c.birthday).slice(0, 5)}` : null]
          .filter(Boolean)
          .join(" · ") || "Sem telefone"}
        action={
          <div className="flex flex-wrap gap-2">
            <LinkButton href={`/app/balcao?cliente=${c.id}`}>
              <Receipt aria-hidden className="size-[18px]" />
              Atender no balcão
            </LinkButton>
            {showPhone ? (
              <a
                href={whatsappLink(c.phone!)}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClass("secondary")}
              >
                <MessageCircle aria-hidden className="size-[18px]" />
                WhatsApp
              </a>
            ) : null}
            {can(role, "customers.edit") ? (
              <LinkButton href={`/app/clientes/${c.id}/editar`} variant="secondary">
                <Pencil aria-hidden className="size-[18px]" />
                Editar
              </LinkButton>
            ) : null}
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="flex flex-col gap-6">
          {store.loyaltyEnabled ? (
            <Card>
              <CardHeader title="Cartão fidelidade" />
              <StampCard stamps={c.stamps} total={store.loyaltyTotal} reward={store.loyaltyReward} />
              {complete ? (
                <div className="mt-4">
                  {can(role, "rewards.redeem") ? (
                    <RedeemButton customerId={c.id} reward={store.loyaltyReward} />
                  ) : (
                    <p className="text-sm text-text-2">O resgate do brinde é feito pelo dono ou gerente.</p>
                  )}
                </div>
              ) : null}
            </Card>
          ) : null}

          <Card flush>
            <div className="px-5 pt-5">
              <CardHeader title="Histórico de atendimentos" />
            </div>
            {history.sales.length === 0 ? (
              <EmptyState title="Nenhum atendimento ainda" />
            ) : (
              <ul className="divide-y divide-border border-t border-border">
                {history.sales.map((s) => (
                  <li key={s.id} className="flex items-start justify-between gap-4 px-5 py-3">
                    <div className="min-w-0">
                      <p className={s.status === "voided" ? "text-text-3 line-through" : "font-medium"}>
                        {s.items.map((i) => (i.quantity > 1 ? `${i.quantity}× ${i.description}` : i.description)).join(", ")}
                      </p>
                      <p className="text-sm text-text-2">
                        {formatDateTime(s.occurredAt)} · {PAYMENT_LABEL[s.paymentMethod]}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="tabular font-medium">{formatBRL(s.totalCents)}</p>
                      {s.status === "voided" ? <Badge tone="danger">Estornada</Badge> : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="flex flex-col gap-6">
          <Card>
            <dl className="grid grid-cols-2 gap-4">
              <div>
                <dt className="text-sm text-text-2">Atendimentos</dt>
                <dd className="tabular text-xl font-semibold">{done.length}</dd>
              </div>
              <div>
                <dt className="text-sm text-text-2">Total gasto</dt>
                <dd className="tabular text-xl font-semibold">{formatBRL(spent)}</dd>
              </div>
              <div>
                <dt className="text-sm text-text-2">Última visita</dt>
                <dd className="font-medium">{c.lastVisitAt ? formatDate(c.lastVisitAt) : "—"}</dd>
              </div>
              <div>
                <dt className="text-sm text-text-2">Cliente desde</dt>
                <dd className="font-medium">{formatDate(c.createdAt)}</dd>
              </div>
            </dl>
          </Card>

          <Card>
            <CardHeader title="Mensagens da loja" />
            <p className="text-sm text-text-2">
              {c.marketingConsent
                ? "Aceitou receber mensagens pelo WhatsApp."
                : "Não deu aceite para receber promoções."}
            </p>
            {c.notes ? (
              <>
                <h3 className="mt-4 text-sm font-medium">Observações</h3>
                <p className="mt-1 whitespace-pre-line text-sm text-text-2">{c.notes}</p>
              </>
            ) : null}
          </Card>

          {history.loyalty.length ? (
            <Card>
              <CardHeader title="Movimentos do cartão" />
              <ul className="flex flex-col gap-2 text-sm">
                {history.loyalty.slice(0, 15).map((e) => (
                  <li key={e.id} className="flex justify-between gap-3">
                    <span>
                      {EVENT_LABEL[e.type]}
                      {e.reward ? `: ${e.reward}` : ""}
                    </span>
                    <span className="shrink-0 text-text-2">{formatDate(e.createdAt)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
