"use client";

import { Minus, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createProjectAction } from "@/app/actions/agencia";
import type { CustomerOption } from "@/app/actions/balcao";
import { centsToInput, formatBRL, parseBRL } from "@/lib/money";
import { Button } from "@/ui/button";
import { CheckboxField, TextAreaField, TextField } from "@/ui/field";
import { Alert, Card, CardHeader } from "@/ui/surface";
import { CustomerPicker } from "../../customer-picker";

type ServiceOpt = { id: string; name: string; priceCents: number; steps: string[] };
type Line =
  | { key: number; kind: "service"; serviceId: string; quantity: number; price: string }
  | { key: number; kind: "extra"; title: string; price: string };

let seq = 0;

export function ProjectForm({
  today,
  defaultDue,
  services,
  initialCustomer,
  leadId,
  canCreateCustomer,
  seeMoney,
}: {
  today: string;
  defaultDue: string;
  services: ServiceOpt[];
  initialCustomer: CustomerOption | null;
  leadId?: string;
  canCreateCustomer: boolean;
  seeMoney: boolean;
}) {
  const router = useRouter();
  const [customer, setCustomer] = useState<CustomerOption | null>(initialCustomer);
  const [title, setTitle] = useState("");
  const [start, setStart] = useState(today);
  const [due, setDue] = useState(defaultDue);
  const [spread, setSpread] = useState(true);
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  const priceOf = (l: Line) => {
    if (l.kind === "extra") return parseBRL(l.price) ?? 0;
    const svc = services.find((s) => s.id === l.serviceId);
    const unit = l.price.trim() ? (parseBRL(l.price) ?? 0) : (svc?.priceCents ?? 0);
    return unit * l.quantity;
  };
  const total = lines.reduce((n, l) => n + priceOf(l), 0);
  const deliverableCount = lines.reduce((n, l) => n + (l.kind === "service" ? l.quantity : 1), 0);

  function addService(id: string) {
    const existing = lines.find((l) => l.kind === "service" && l.serviceId === id);
    if (existing) return update(existing.key, { quantity: Math.min(30, (existing as { quantity: number }).quantity + 1) });
    setLines((ls) => [...ls, { key: ++seq, kind: "service", serviceId: id, quantity: 1, price: "" }]);
  }
  function update(key: number, patch: Partial<Line>) {
    setLines((ls) => ls.map((l) => (l.key === key ? ({ ...l, ...patch } as Line) : l)));
  }
  function remove(key: number) {
    setLines((ls) => ls.filter((l) => l.key !== key));
  }

  function submit() {
    setError(undefined);
    if (!customer) return setError("Escolha o cliente.");
    if (!lines.length) return setError("Adicione pelo menos um serviço.");
    startTransition(async () => {
      const r = await createProjectAction({
        customerId: customer.id,
        title: title.trim() || `${customer.name} – ${new Date(`${start}T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}`,
        startDate: start,
        dueDate: due,
        spread,
        notes,
        leadId,
        items: lines.map((l) =>
          l.kind === "service"
            ? { kind: "service" as const, serviceId: l.serviceId, quantity: l.quantity, price: l.price }
            : { kind: "extra" as const, title: l.title, price: l.price },
        ),
      });
      if (!r.ok) return setError(r.error);
      router.push(`/app/projetos/${r.data.id}`);
    });
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="flex flex-col gap-6">
        <Card>
          <CardHeader title="Cliente e prazos" />
          <div className="flex flex-col gap-4">
            <CustomerPicker
              value={customer}
              onChange={setCustomer}
              canCreate={canCreateCustomer}
              loyaltyTotal={null}
              emptyHint="Todo projeto é de um cliente."
            />
            <TextField
              label="Nome do projeto"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={80}
              placeholder="Ex.: Conteúdo de janeiro"
              hint="Se deixar em branco, usamos o nome do cliente e o mês."
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label="Início" type="date" value={start} onChange={(e) => setStart(e.target.value)} required />
              <TextField label="Prazo final" type="date" value={due} min={start} onChange={(e) => setDue(e.target.value)} required />
            </div>
            <CheckboxField
              checked={spread}
              onChange={(e) => setSpread(e.target.checked)}
              label="Distribuir as entregas no período"
              hint="Com 4 reels em 4 semanas, um vence por semana. Desmarcado, todos vencem no prazo final."
            />
            <TextAreaField label="Observações" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} placeholder="Briefing, links, combinados…" />
          </div>
        </Card>

        <Card>
          <CardHeader title="Serviços e adicionais" description="Toque num serviço para adicionar. As etapas aparecem embaixo de cada um." />
          <div className="mb-4 flex flex-wrap gap-2">
            {services.map((s) => (
              <Button key={s.id} variant="secondary" size="sm" onClick={() => addService(s.id)}>
                <Plus aria-hidden className="size-4" />
                {s.name}
              </Button>
            ))}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setLines((ls) => [...ls, { key: ++seq, kind: "extra", title: "", price: "" }])}
            >
              <Plus aria-hidden className="size-4" />
              Adicional livre
            </Button>
          </div>

          {lines.length === 0 ? (
            <p className="rounded-md border border-dashed border-border-strong px-4 py-6 text-center text-sm text-text-2">
              Nenhum serviço ainda.
            </p>
          ) : (
            <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
              {lines.map((l) => {
                if (l.kind === "extra") {
                  return (
                    <li key={l.key} className="grid items-end gap-3 p-3 sm:grid-cols-[1fr_140px_auto]">
                      <TextField
                        label="Adicional"
                        value={l.title}
                        onChange={(e) => update(l.key, { title: e.target.value })}
                        placeholder="Ex.: Entrega de vídeo terceirizado"
                        maxLength={80}
                      />
                      <TextField
                        label="Valor (R$)"
                        inputMode="decimal"
                        value={l.price}
                        onChange={(e) => update(l.key, { price: e.target.value })}
                        placeholder="0,00"
                      />
                      <Button variant="ghost" aria-label="Remover adicional" onClick={() => remove(l.key)}>
                        <Trash2 aria-hidden className="size-4" />
                      </Button>
                    </li>
                  );
                }
                const svc = services.find((s) => s.id === l.serviceId)!;
                return (
                  <li key={l.key} className="p-3">
                    <div className="flex flex-wrap items-end gap-3">
                      <div className="min-w-40 flex-1">
                        <p className="font-medium">{svc.name}</p>
                        <p className="text-sm text-text-2">
                          {svc.steps.length ? svc.steps.join(" → ") : "Sem etapas padrão (defina em Ajustes)"}
                        </p>
                      </div>
                      <div className="flex items-center gap-1" role="group" aria-label={`Quantidade de ${svc.name}`}>
                        <Button
                          variant="secondary"
                          size="sm"
                          aria-label="Diminuir"
                          onClick={() => (l.quantity > 1 ? update(l.key, { quantity: l.quantity - 1 }) : remove(l.key))}
                        >
                          <Minus aria-hidden className="size-4" />
                        </Button>
                        <span className="tabular w-8 text-center font-semibold">{l.quantity}</span>
                        <Button
                          variant="secondary"
                          size="sm"
                          aria-label="Aumentar"
                          onClick={() => update(l.key, { quantity: Math.min(30, l.quantity + 1) })}
                        >
                          <Plus aria-hidden className="size-4" />
                        </Button>
                      </div>
                      {seeMoney ? (
                        <TextField
                          label="Preço por unidade"
                          className="w-36"
                          inputMode="decimal"
                          value={l.price}
                          placeholder={centsToInput(svc.priceCents)}
                          onChange={(e) => update(l.key, { price: e.target.value })}
                        />
                      ) : null}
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
              <dt className="text-text-2">Entregas</dt>
              <dd className="tabular font-medium">{deliverableCount}</dd>
            </div>
            {seeMoney ? (
              <div className="flex justify-between">
                <dt className="text-text-2">Valor do projeto</dt>
                <dd className="tabular text-lg font-semibold">{formatBRL(total)}</dd>
              </div>
            ) : null}
          </dl>
          <div className="mt-4 flex flex-col gap-3">
            {error ? <Alert tone="danger">{error}</Alert> : null}
            <Button size="lg" onClick={submit} disabled={pending}>
              {pending ? "Criando…" : "Criar projeto"}
            </Button>
          </div>
        </Card>
      </aside>
    </div>
  );
}

