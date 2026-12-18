import { Store } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { SITUATION, type Situation } from "@/lib/billing";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { SEGMENT_INFO } from "@/lib/segments";
import { requirePlatformAdmin } from "@/server/auth/platform";
import { db } from "@/server/db";
import { getPlatformSettings, platformOverview } from "@/server/platform";
import { Alert, Badge, Card, CardHeader, EmptyState, PageHeader } from "@/ui/surface";
import { StatTile } from "../report-ui";
import { ReceivingForm } from "./receiving-form";

export const metadata: Metadata = { title: "Lojas" };

const FILTERS: Array<{ key: string; label: string; match: Situation[] | null }> = [
  { key: "", label: "Todas", match: null },
  { key: "atencao", label: "Precisam de atenção", match: ["late", "soon", "trialOver", "none"] },
  { key: "em-dia", label: "Em dia", match: ["ok", "soon", "courtesy", "trial"] },
  { key: "suspensas", label: "Suspensas", match: ["suspended"] },
];

export default async function StoresPage({ searchParams }: PageProps<"/app/lojas">) {
  const admin = await requirePlatformAdmin();
  const sp = await searchParams;
  const [o, settings] = await Promise.all([platformOverview(db, admin), getPlatformSettings(db)]);
  const filter = FILTERS.find((f) => f.key === sp.ver) ?? FILTERS[0];
  const rows = o.stores.filter((s) => !filter.match || filter.match.includes(s.situation));

  return (
    <>
      <PageHeader
        back={{ href: "/app/mais", label: "Mais", mobileOnly: true }}
        title="Lojas"
        description="Quem usa o sistema, a mensalidade de cada loja e o acesso. Você não vê vendas nem clientes delas."
      />
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile
          label="Mensalidades por mês"
          value={formatBRL(o.monthlyCents)}
          hint={`${o.payingCount} ${o.payingCount === 1 ? "loja pagante" : "lojas pagantes"}`}
        />
        <StatTile label="Recebido neste mês" value={formatBRL(o.receivedCents)} />
        <StatTile label="Atrasadas" value={<span className={o.lateCount ? "text-danger" : undefined}>{o.lateCount}</span>} />
        <StatTile label="Lojas cadastradas" value={String(o.stores.length)} />
      </div>

      {!settings.pixKey ? (
        <div className="mb-6">
          <Alert tone="warning">Cadastre a sua chave Pix no fim desta página. É ela que aparece para as lojas pagarem.</Alert>
        </div>
      ) : null}

      <Card flush className="mb-6">
        <nav aria-label="Filtrar lojas" className="flex flex-wrap gap-2 border-b border-border px-5 py-4">
          {FILTERS.map((f) => (
            <Link
              key={f.key}
              href={f.key ? `/app/lojas?ver=${f.key}` : "/app/lojas"}
              aria-current={f === filter ? "page" : undefined}
              className={cn(
                "inline-flex h-9 items-center rounded-md px-3 text-sm font-medium",
                f === filter ? "bg-accent-soft text-accent" : "text-text-2 hover:bg-surface-2",
              )}
            >
              {f.label} ({o.stores.filter((s) => !f.match || f.match.includes(s.situation)).length})
            </Link>
          ))}
        </nav>
        {rows.length ? (
          <ul className="divide-y divide-border">
            {rows.map((s) => {
              const st = SITUATION[s.situation];
              return (
                <li key={s.id}>
                  <Link href={`/app/lojas/${s.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 hover:bg-surface-2">
                    <div className="min-w-52 flex-1">
                      <p className="font-medium">{s.name}</p>
                      <p className="break-words text-sm text-text-2">
                        {SEGMENT_INFO[s.segment].label} · {s.owner ? s.owner.name : "Sem dono"}
                        {s.lastSeen ? ` · último acesso em ${formatDate(s.lastSeen)}` : ""}
                      </p>
                    </div>
                    {s.billing?.dueOn ? (
                      <span className="text-sm text-text-2">
                        {s.situation === "late" ? "Venceu em" : s.billing.plan === "trial" ? "Teste até" : "Vence em"} {formatDate(s.billing.dueOn)}
                      </span>
                    ) : null}
                    <Badge tone={st.tone}>{st.label}</Badge>
                    {s.billing?.plan === "monthly" ? (
                      <span className="tabular whitespace-nowrap font-semibold">{formatBRL(s.billing.priceCents)}/mês</span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState icon={<Store />} title={o.stores.length ? "Nenhuma loja neste filtro" : "Nenhuma loja ainda"}>
            {o.stores.length ? null : "Quando um cliente se cadastrar no sistema, a loja dele aparece aqui."}
          </EmptyState>
        )}
      </Card>

      <Card>
        <CardHeader title="Como você recebe" description="Aparece para o dono de cada loja na hora de pagar a mensalidade." />
        <ReceivingForm
          initial={{ pixKey: settings.pixKey ?? "", pixName: settings.pixName ?? "", whatsapp: formatPhone(settings.whatsapp) }}
        />
      </Card>
    </>
  );
}
