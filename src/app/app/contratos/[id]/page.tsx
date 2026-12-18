import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CHARGE_LABEL, CONTRACT_STATUS } from "@/lib/agency-labels";
import { formatDate, formatMonth, localDay } from "@/lib/dates";
import { centsToInput, formatBRL } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { SEGMENT_INFO } from "@/lib/segments";
import { listServiceSteps } from "@/server/agency";
import { can } from "@/server/auth/permissions";
import { requireStore } from "@/server/auth/session";
import { listServices } from "@/server/catalog";
import { chargeStatus, getContract, syncContracts } from "@/server/contracts";
import { db } from "@/server/db";
import { Badge, Card, CardHeader, PageHeader } from "@/ui/surface";
import { ContractForm } from "../contract-form";
import { ContractActions } from "./contract-actions";

export const metadata: Metadata = { title: "Contrato" };

export default async function ContractPage({ params, searchParams }: PageProps<"/app/contratos/[id]">) {
  const { store, role } = await requireStore("reports.view");
  if (SEGMENT_INFO[store.segment].flow !== "projetos") redirect("/app");
  const { id } = await params;
  const editing = (await searchParams).editar === "1";
  const today = localDay();
  await syncContracts(db, store.id, today, id);
  const data = await getContract(db, store.id, id);
  if (!data) notFound();
  const c = data.contract;
  const canEdit = can(role, "contracts.edit") && c.status !== "canceled";
  const st = CONTRACT_STATUS[c.status];

  if (editing && canEdit) {
    const [services, steps] = await Promise.all([listServices(db, store.id), listServiceSteps(db, store.id)]);
    return (
      <>
        <PageHeader back={{ href: `/app/contratos/${id}`, label: "Contrato" }} title={`Editar pacote · ${data.customerName}`} />
        <ContractForm
          contractId={id}
          services={services.map((s) => ({
            id: s.id,
            name: s.name,
            priceCents: s.priceCents,
            steps: steps.filter((x) => x.serviceId === s.id).map((x) => x.name),
          }))}
          initial={{
            title: c.title,
            monthly: centsToInput(c.monthlyCents),
            billingDay: c.billingDay,
            startDate: c.startDate,
            endDate: c.endDate ?? "",
            spread: c.spread,
            notes: c.notes ?? "",
            items: data.items.map((i) =>
              i.serviceId ? { kind: "service" as const, serviceId: i.serviceId, quantity: i.quantity } : { kind: "extra" as const, title: i.title },
            ),
          }}
        />
      </>
    );
  }

  const open = data.cycles.reduce((n, p) => n + (p.status === "canceled" ? 0 : Math.max(p.priceCents - p.receivedCents, 0)), 0);
  const received = data.cycles.reduce((n, p) => n + p.receivedCents, 0);

  return (
    <>
      <PageHeader
        back={{ href: "/app/contratos", label: "Contratos" }}
        title={data.customerName}
        description={`${c.title} · desde ${formatDate(c.startDate)}${c.endDate ? ` · até ${formatDate(c.endDate)}` : ""}`}
        action={canEdit ? <ContractActions id={id} status={c.status} canGenerate={c.status === "active" && Boolean(data.nextStart)} /> : null}
      />

      <div className="mb-6 grid items-start gap-6 lg:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader title="Pacote mensal" description="O que vira entrega a cada mês de contrato." />
          <ul className="flex flex-col gap-2">
            {data.items.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-3 rounded-md bg-surface-2 px-3 py-2">
                <span className="font-medium">{i.title}</span>
                <span className="tabular text-text-2">{i.quantity}×/mês</span>
              </li>
            ))}
          </ul>
          {c.notes ? <p className="mt-4 whitespace-pre-line text-sm text-text-2">{c.notes}</p> : null}
        </Card>
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Resumo</h2>
            <Badge tone={st.tone}>{st.label}</Badge>
          </div>
          <dl className="flex flex-col gap-2 text-[15px]">
            <Row label="Mensalidade" value={formatBRL(c.monthlyCents)} strong />
            <Row label="Vencimento" value={`Dia ${c.billingDay}`} />
            <Row label="Recebido no total" value={formatBRL(received)} />
            <Row label="Em aberto" value={<span className={open ? "text-danger" : undefined}>{formatBRL(open)}</span>} />
            <Row
              label="Próximo mês"
              value={c.status === "active" && data.nextStart ? formatDate(data.nextStart) : c.status === "active" ? "Contrato no fim" : "—"}
            />
            {data.customerPhone ? <Row label="Telefone" value={formatPhone(data.customerPhone)} /> : null}
          </dl>
        </Card>
      </div>

      <Card flush>
        <div className="px-5 pt-5">
          <CardHeader title="Meses de contrato" description="Cada mês é um projeto: abra para acompanhar a produção, incluir avulsos ou registrar o pagamento." />
        </div>
        {data.cycles.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-text-2">
            Nenhum mês gerado ainda. O primeiro aparece {GENERATE_HINT}.
          </p>
        ) : (
          <ul className="divide-y divide-border border-t border-border">
            {data.cycles.map((p) => {
              const due = p.billingDueDate ? String(p.billingDueDate).slice(0, 10) : null;
              const cs = p.status === "canceled" ? null : due ? chargeStatus(p.priceCents, p.receivedCents, due, today) : null;
              return (
                <li key={p.id}>
                  <Link href={`/app/projetos/${p.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 hover:bg-surface-2">
                    <div className="min-w-44 flex-1">
                      <p className="font-medium">{p.period ? capitalize(formatMonth(p.period)) : p.title}</p>
                      <p className="text-sm text-text-2">
                        Produção {formatDate(p.startDate)} a {formatDate(p.dueDate)}
                        {p.status === "done" ? " · entregue" : p.status === "canceled" ? " · cancelado" : ""}
                      </p>
                    </div>
                    {due ? <span className="text-sm text-text-2">Vence {formatDate(due)}</span> : null}
                    {cs ? <Badge tone={CHARGE_LABEL[cs].tone}>{CHARGE_LABEL[cs].label}</Badge> : null}
                    <span className="tabular w-28 text-right font-semibold">{formatBRL(p.priceCents)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const GENERATE_HINT = "uma semana antes do início";

function Row({ label, value, strong }: { label: string; value: React.ReactNode; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-text-2">{label}</dt>
      <dd className={strong ? "tabular text-lg font-semibold" : "tabular font-medium"}>{value}</dd>
    </div>
  );
}
