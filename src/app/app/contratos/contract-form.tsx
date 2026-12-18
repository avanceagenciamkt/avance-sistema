"use client";

import { Minus, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createContractAction, updateContractAction } from "@/app/actions/agencia";
import type { CustomerOption } from "@/app/actions/balcao";
import { formatBRL, parseBRL } from "@/lib/money";
import { Button } from "@/ui/button";
import { CheckboxField, SelectField, TextAreaField, TextField } from "@/ui/field";
import { Alert, Card, CardHeader } from "@/ui/surface";
import { CustomerPicker } from "../customer-picker";

type ServiceOpt = { id: string; name: string; priceCents: number; steps: string[] };
type Line = { key: number; kind: "service"; serviceId: string; quantity: number } | { key: number; kind: "extra"; title: string };

export type ContractFormValues = {
  title: string;
  monthly: string;
  billingDay: number;
  startDate: string;
  endDate: string;
  spread: boolean;
  notes: string;
  items: Array<{ kind: "service"; serviceId: string; quantity: number } | { kind: "extra"; title: string }>;
};

let seq = 0;
const DAYS = Array.from({ length: 28 }, (_, i) => ({ value: String(i + 1), label: `Dia ${i + 1}` }));

/** Cadastro e edição do pacote mensal. Na edição, cliente e início ficam fixos. */
export function ContractForm({
  services,
  initial,
  contractId,
  initialCustomer,
  leadId,
  canCreateCustomer,
}: {
  services: ServiceOpt[];
  initial: ContractFormValues;
  contractId?: string;
  initialCustomer?: CustomerOption | null;
  leadId?: string;
  canCreateCustomer?: boolean;
}) {
  const router = useRouter();
  const editing = Boolean(contractId);
  const [customer, setCustomer] = useState<CustomerOption | null>(initialCustomer ?? null);
  const [v, setV] = useState(initial);
  const [lines, setLines] = useState<Line[]>(() => initial.items.map((i) => ({ ...i, key: ++seq })));
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const set = <K extends keyof ContractFormValues>(k: K, value: ContractFormValues[K]) => setV((x) => ({ ...x, [k]: value }));

  const monthlyCents = parseBRL(v.monthly) ?? 0;
  const avulso = lines.reduce((n, l) => {
    if (l.kind !== "service") return n;
    return n + (services.find((s) => s.id === l.serviceId)?.priceCents ?? 0) * l.quantity;
  }, 0);
  const deliverables = lines.reduce((n, l) => n + (l.kind === "service" ? l.quantity : 1), 0);
  const saving = avulso > monthlyCents && monthlyCents > 0 ? Math.round((1 - monthlyCents / avulso) * 100) : 0;

  function addService(id: string) {
    const existing = lines.find((l) => l.kind === "service" && l.serviceId === id);
    if (existing && existing.kind === "service") return update(existing.key, { quantity: Math.min(30, existing.quantity + 1) });
    setLines((ls) => [...ls, { key: ++seq, kind: "service", serviceId: id, quantity: 1 }]);
  }
  function update(key: number, patch: Partial<Line>) {
    setLines((ls) => ls.map((l) => (l.key === key ? ({ ...l, ...patch } as Line) : l)));
  }
  const remove = (key: number) => setLines((ls) => ls.filter((l) => l.key !== key));

  function submit() {
    setError(undefined);
    if (!editing && !customer) return setError("Escolha o cliente.");
    if (!lines.length) return setError("Inclua pelo menos um serviço no pacote.");
    const items = lines.map((l) =>
      l.kind === "service"
        ? { kind: "service" as const, serviceId: l.serviceId, quantity: l.quantity }
        : { kind: "extra" as const, title: l.title },
    );
    const common = { title: v.title, monthly: v.monthly, billingDay: v.billingDay, endDate: v.endDate, spread: v.spread, notes: v.notes, items };
    start(async () => {
      if (contractId) {
        const r = await updateContractAction(contractId, common);
        if (!r.ok) return setError(r.error);
        router.push(`/app/contratos/${contractId}`);
        router.refresh();
        return;
      }
      const r = await createContractAction({ ...common, customerId: customer!.id, startDate: v.startDate, leadId });
      if (!r.ok) return setError(r.error);
      router.push(`/app/contratos/${r.data.id}`);
    });
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="flex flex-col gap-6">
        <Card>
          <CardHeader title="Cliente e cobrança" />
          <div className="flex flex-col gap-4">
            {editing ? null : (
              <CustomerPicker
                value={customer}
                onChange={setCustomer}
                canCreate={Boolean(canCreateCustomer)}
                loyaltyTotal={null}
                emptyHint="Todo contrato é de um cliente."
              />
            )}
            <TextField
              label="Nome do pacote"
              value={v.title}
              onChange={(e) => set("title", e.target.value)}
              maxLength={60}
              placeholder="Ex.: Gestão de redes sociais"
              hint="Cada mês vira um projeto com este nome e o mês."
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="Valor mensal (R$)"
                inputMode="decimal"
                value={v.monthly}
                onChange={(e) => set("monthly", e.target.value)}
                placeholder="1.500,00"
              />
              <SelectField
                label="Vencimento"
                value={String(v.billingDay)}
                onChange={(e) => set("billingDay", Number(e.target.value))}
                options={DAYS}
                hint="Vence no próximo dia escolhido depois do início de cada mês de contrato."
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="Início do contrato"
                type="date"
                value={v.startDate}
                onChange={(e) => set("startDate", e.target.value)}
                disabled={editing}
                hint={editing ? "O início não muda depois de criado." : "Cada mês de contrato começa neste dia. Se for uma data passada, os meses já decorridos também são gerados."}
              />
              <TextField
                label="Término (opcional)"
                type="date"
                value={v.endDate}
                min={v.startDate}
                onChange={(e) => set("endDate", e.target.value)}
                hint="Fim da fidelidade. Vazio: renova todo mês até cancelar."
              />
            </div>
            <CheckboxField
              checked={v.spread}
              onChange={(e) => set("spread", e.target.checked)}
              label="Distribuir as entregas ao longo do mês"
              hint="Com 4 reels, um vence por semana. Desmarcado, todos vencem no fim do mês."
            />
            <TextAreaField
              label="Observações"
              value={v.notes}
              onChange={(e) => set("notes", e.target.value)}
              maxLength={1000}
              placeholder="Escopo, redes atendidas, combinados…"
            />
          </div>
        </Card>

        <Card>
          <CardHeader
            title="O que entra todo mês"
            description="Os serviços do pacote viram entregas com as etapas padrão em cada mês. Itens sem etapas (como um relatório) entram como entrega simples."
          />
          <div className="mb-4 flex flex-wrap gap-2">
            {services.map((s) => (
              <Button key={s.id} variant="secondary" size="sm" onClick={() => addService(s.id)}>
                <Plus aria-hidden className="size-4" />
                {s.name}
              </Button>
            ))}
            <Button variant="ghost" size="sm" onClick={() => setLines((ls) => [...ls, { key: ++seq, kind: "extra", title: "" }])}>
              <Plus aria-hidden className="size-4" />
              Item livre
            </Button>
          </div>
          {lines.length === 0 ? (
            <p className="rounded-md border border-dashed border-border-strong px-4 py-6 text-center text-sm text-text-2">
              Nenhum serviço no pacote ainda.
            </p>
          ) : (
            <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
              {lines.map((l) => {
                if (l.kind === "extra") {
                  return (
                    <li key={l.key} className="flex items-end gap-3 p-3">
                      <TextField
                        label="Item"
                        className="flex-1"
                        value={l.title}
                        onChange={(e) => update(l.key, { title: e.target.value })}
                        placeholder="Ex.: Relatório mensal de resultados"
                        maxLength={80}
                      />
                      <Button variant="ghost" aria-label="Remover item" onClick={() => remove(l.key)}>
                        <Trash2 aria-hidden className="size-4" />
                      </Button>
                    </li>
                  );
                }
                const svc = services.find((s) => s.id === l.serviceId);
                return (
                  <li key={l.key} className="flex flex-wrap items-center gap-3 p-3">
                    <div className="min-w-40 flex-1">
                      <p className="font-medium">{svc?.name ?? "Serviço removido"}</p>
                      <p className="text-sm text-text-2">{svc?.steps.length ? svc.steps.join(" → ") : "Sem etapas padrão"}</p>
                    </div>
                    <div className="flex items-center gap-1" role="group" aria-label={`Quantidade por mês de ${svc?.name ?? "serviço"}`}>
                      <Button
                        variant="secondary"
                        size="sm"
                        aria-label="Diminuir"
                        onClick={() => (l.quantity > 1 ? update(l.key, { quantity: l.quantity - 1 }) : remove(l.key))}
                      >
                        <Minus aria-hidden className="size-4" />
                      </Button>
                      <span className="tabular w-8 text-center font-semibold">{l.quantity}</span>
                      <Button variant="secondary" size="sm" aria-label="Aumentar" onClick={() => update(l.key, { quantity: Math.min(30, l.quantity + 1) })}>
                        <Plus aria-hidden className="size-4" />
                      </Button>
                      <span className="ml-1 text-sm text-text-2">/mês</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      <aside className="lg:sticky lg:top-6 lg:self-start">
        <Card>
          <CardHeader title="Resumo" />
          <dl className="flex flex-col gap-2 text-[15px]">
            <div className="flex justify-between">
              <dt className="text-text-2">Entregas por mês</dt>
              <dd className="tabular font-medium">{deliverables}</dd>
            </div>
            {avulso > 0 ? (
              <div className="flex justify-between">
                <dt className="text-text-2">Se fosse avulso</dt>
                <dd className="tabular font-medium">{formatBRL(avulso)}</dd>
              </div>
            ) : null}
            <div className="flex justify-between">
              <dt className="text-text-2">Mensalidade</dt>
              <dd className="tabular text-lg font-semibold">{formatBRL(monthlyCents)}</dd>
            </div>
            {saving > 0 ? <p className="text-sm text-success">O cliente economiza {saving}% com o pacote.</p> : null}
          </dl>
          <div className="mt-4 flex flex-col gap-3">
            {error ? <Alert tone="danger">{error}</Alert> : null}
            <Button size="lg" onClick={submit} disabled={pending}>
              {pending ? "Salvando…" : editing ? "Salvar pacote" : "Criar contrato"}
            </Button>
            {editing ? (
              <p className="text-sm text-text-2">As mudanças valem a partir do próximo mês gerado. Ajuste o mês atual direto no projeto.</p>
            ) : null}
          </div>
        </Card>
      </aside>
    </div>
  );
}
