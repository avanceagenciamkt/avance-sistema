import { MessageCircle } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { daysBetween, PLAN_LABEL, SITUATION } from "@/lib/billing";
import { addDays, formatDate, localDay } from "@/lib/dates";
import { centsToInput, formatBRL } from "@/lib/money";
import { PAYMENT_LABEL } from "@/lib/payments";
import { formatPhone, whatsappLink } from "@/lib/phone";
import { SEGMENT_INFO } from "@/lib/segments";
import { requirePlatformAdmin } from "@/server/auth/platform";
import { db } from "@/server/db";
import { getPlatformSettings, platformStore } from "@/server/platform";
import { buttonClass } from "@/ui/button";
import { Badge, Card, CardHeader, PageHeader } from "@/ui/surface";
import { PaymentForm, PlanForm, StatusButton, VoidButton } from "./forms";

export const metadata: Metadata = { title: "Loja" };

export default async function StorePage({ params }: PageProps<"/app/lojas/[id]">) {
  const admin = await requirePlatformAdmin();
  const [s, settings] = await Promise.all([platformStore(db, admin, (await params).id), getPlatformSettings(db)]);
  if (!s) notFound();
  const today = localDay();
  const st = SITUATION[s.situation];
  const b = s.billing;
  const due = b?.dueOn ?? null;
  const overdueDays = due ? daysBetween(due, today) : 0;
  const last = s.payments.find((p) => !p.voidedAt);

  const hello = `Olá${s.owners[0] ? `, ${s.owners[0].name.split(" ")[0]}` : ""}!`;
  const pix = settings.pixKey ? ` A chave Pix é ${settings.pixKey}${settings.pixName ? ` (${settings.pixName})` : ""}.` : "";
  let message = `${hello} Aqui é da AVANCE, sobre o sistema da loja ${s.name}.`;
  if (b?.plan === "monthly" && due) {
    message = `${hello} A mensalidade do sistema da loja ${s.name}, de ${formatBRL(b.priceCents)}, ${overdueDays > 0 ? "venceu" : "vence"} em ${formatDate(due)}.${pix}`;
  } else if (b?.plan === "trial" && due) {
    message = `${hello} O teste grátis do sistema da loja ${s.name} ${overdueDays > 0 ? "terminou em" : "vai até"} ${formatDate(due)}. Vamos continuar?`;
  }

  return (
    <>
      <PageHeader
        back={{ href: "/app/lojas", label: "Lojas" }}
        title={s.name}
        description={`${SEGMENT_INFO[s.segment].label} · cadastrada em ${formatDate(s.createdAt)}`}
        action={<Badge tone={st.tone}>{st.label}</Badge>}
      />
      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader
              title={b?.plan === "monthly" ? `Mensalidade de ${formatBRL(b.priceCents)}` : b ? PLAN_LABEL[b.plan] : "Sem plano"}
              description={b ? undefined : "A loja funciona normalmente até você definir um plano."}
            />
            {b?.plan === "monthly" && due ? (
              <PaymentForm
                key={`${due}-${b.priceCents}`}
                storeId={s.id}
                priceCents={b.priceCents}
                dueOn={due}
                today={today}
                dueText={
                  overdueDays > 0
                    ? `Venceu em ${formatDate(due)}, há ${overdueDays} ${overdueDays === 1 ? "dia" : "dias"}.`
                    : overdueDays === 0
                      ? "Vence hoje."
                      : `Vence em ${formatDate(due)}.`
                }
              />
            ) : (
              <p className="text-[15px] text-text-2">
                {b?.plan === "trial" && due
                  ? `Teste ${overdueDays > 0 ? "terminou em" : "até"} ${formatDate(due)}. Para registrar pagamentos, mude o plano para Mensalidade.`
                  : "Para registrar pagamentos, defina a mensalidade no plano."}
              </p>
            )}
          </Card>
          <Card>
            <CardHeader title="Plano" description="O dono é avisado no sistema 5 dias antes do vencimento." />
            <PlanForm
              // Recomeça só quando um pagamento muda o vencimento; ao salvar o plano, mantém a confirmação na tela.
              key={`${last?.id}-${s.payments.length}`}
              storeId={s.id}
              initial={{
                plan: b?.plan ?? "trial",
                price: b?.priceCents ? centsToInput(b.priceCents) : "",
                dueOn: due ?? addDays(today, 14),
                contactPhone: formatPhone(b?.contactPhone),
                note: b?.note ?? "",
              }}
            />
          </Card>
        </div>
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader title="Contato" />
            <ul className="flex flex-col gap-2 text-[15px]">
              {s.owners.map((o) => (
                <li key={o.email}>
                  <span className="font-medium">{o.name}</span>
                  <span className="block break-all text-sm text-text-2">{o.email}</span>
                </li>
              ))}
            </ul>
            {b?.contactPhone ? (
              <a
                href={whatsappLink(b.contactPhone, message)}
                target="_blank"
                rel="noreferrer"
                className={buttonClass("secondary", "md", "mt-4")}
              >
                <MessageCircle aria-hidden className="size-[18px]" />
                Avisar no WhatsApp
              </a>
            ) : (
              <p className="mt-3 text-sm text-text-2">Preencha o WhatsApp no plano para mandar o aviso com a mensagem pronta.</p>
            )}
          </Card>
          <Card>
            <CardHeader
              title="Acesso"
              description={
                s.status === "active"
                  ? "Suspender bloqueia a entrada da equipe e tira os links dos clientes do ar. Nenhum dado é apagado."
                  : "A loja está bloqueada. Os dados continuam guardados."
              }
            />
            <StatusButton storeId={s.id} storeName={s.name} status={s.status} />
          </Card>
          <Card flush>
            <div className="px-5 pt-5">
              <CardHeader title="Pagamentos" />
            </div>
            {s.payments.length ? (
              <ul className="divide-y divide-border border-t border-border">
                {s.payments.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-3">
                    <div className={p.voidedAt ? "text-text-3 line-through" : undefined}>
                      <p className="tabular font-medium">{formatBRL(p.amountCents)}</p>
                      <p className="text-sm">
                        {formatDate(p.paidOn)} · {PAYMENT_LABEL[p.method]}
                        {p.months > 1 ? ` · ${p.months} meses` : ""}
                      </p>
                    </div>
                    {p.voidedAt ? (
                      <Badge>Desfeito</Badge>
                    ) : p === last ? (
                      <VoidButton storeId={s.id} paymentId={p.id} text={`${formatBRL(p.amountCents)} de ${formatDate(p.paidOn)}`} />
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 pb-5 text-sm text-text-2">Nenhum pagamento registrado.</p>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
