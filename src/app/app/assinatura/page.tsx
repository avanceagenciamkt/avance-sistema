import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PLAN_LABEL, SITUATION, situationOf } from "@/lib/billing";
import { formatDate, localDay } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { PAYMENT_LABEL } from "@/lib/payments";
import { requireStore } from "@/server/auth/session";
import { db } from "@/server/db";
import { getPlatformSettings, storeSubscription, subscriptionPayments } from "@/server/platform";
import { PayBox } from "@/ui/pay-box";
import { Badge, Card, CardHeader, PageHeader } from "@/ui/surface";

export const metadata: Metadata = { title: "Mensalidade do sistema" };

export default async function SubscriptionPage() {
  const { store } = await requireStore("settings.edit");
  const [b, settings, payments] = await Promise.all([
    storeSubscription(db, store.id),
    getPlatformSettings(db),
    subscriptionPayments(db, store.id),
  ]);
  if (!b) redirect("/app/ajustes");
  const today = localDay();
  const st = SITUATION[situationOf(store.status, b, today)];

  return (
    <>
      <PageHeader back={{ href: "/app/ajustes", label: "Ajustes" }} title="Mensalidade do sistema" description={store.name} />
      <div className="flex max-w-2xl flex-col gap-6">
        <Card>
          <CardHeader title={PLAN_LABEL[b.plan]} action={<Badge tone={st.tone}>{st.label}</Badge>} />
          {b.plan === "monthly" && b.dueOn ? (
            <>
              <p className="tabular text-2xl font-semibold">{formatBRL(b.priceCents)} por mês</p>
              <p className="mb-5 mt-1 text-text-2">
                {b.dueOn < today ? "Venceu em" : "Próximo vencimento:"} {formatDate(b.dueOn)}
              </p>
              <PayBox {...settings} message={`Olá! Segue o comprovante da mensalidade do sistema da loja ${store.name}, de ${formatBRL(b.priceCents)}.`} />
            </>
          ) : b.plan === "trial" && b.dueOn ? (
            <>
              <p className="mb-4">
                {b.dueOn < today ? "Seu teste grátis terminou em" : "Teste grátis até"} {formatDate(b.dueOn)}. Para continuar, fale com a AVANCE.
              </p>
              <PayBox pixKey={null} pixName={null} whatsapp={settings.whatsapp} message={`Olá! Quero continuar com o sistema na loja ${store.name}.`} />
            </>
          ) : (
            <p>Sua loja usa o sistema sem mensalidade.</p>
          )}
        </Card>
        {payments.length ? (
          <Card flush>
            <div className="px-5 pt-5">
              <CardHeader title="Pagamentos confirmados" />
            </div>
            <ul className="divide-y divide-border border-t border-border">
              {payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-4 px-5 py-3">
                  <span>
                    {formatDate(p.paidOn)} · {PAYMENT_LABEL[p.method]}
                    <span className="block text-sm text-text-2">Pago até {formatDate(p.dueAfter)}</span>
                  </span>
                  <span className="tabular font-medium">{formatBRL(p.amountCents)}</span>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
      </div>
    </>
  );
}
