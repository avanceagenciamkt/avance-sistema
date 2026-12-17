"use client";

import { Minus, Plus, PlusCircle, Stamp, Trash2 } from "lucide-react";
import { useMemo, useState, useTransition } from "react";
import { registerSaleAction, type CustomerOption } from "@/app/actions/balcao";
import { cn } from "@/lib/cn";
import { formatBRL, parseBRL } from "@/lib/money";
import { PAYMENT_OPTIONS } from "@/lib/payments";
import type { PaymentMethod } from "@/server/db/schema";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { CheckboxField, TextField } from "@/ui/field";
import { StampCard } from "@/ui/stamp-card";
import { Alert, Card, CardHeader } from "@/ui/surface";
import { CustomerPicker } from "./customer-picker";
import { RedeemButton } from "./redeem-button";

type ServiceOption = { id: string; name: string; priceCents: number };
type Line =
  | { key: string; serviceId: string; description: string; unitPriceCents: number; quantity: number }
  | { key: string; serviceId: null; description: string; unitPriceCents: number; quantity: number };

type Loyalty = { enabled: boolean; total: number; reward: string };

export function Counter({
  services,
  loyalty,
  canRedeem,
  canCreateCustomer,
  canPickCustomer,
  initialCustomer,
}: {
  services: ServiceOption[];
  loyalty: Loyalty;
  canRedeem: boolean;
  canCreateCustomer: boolean;
  canPickCustomer: boolean;
  initialCustomer: CustomerOption | null;
}) {
  const [customer, setCustomer] = useState<CustomerOption | null>(initialCustomer);
  const [lines, setLines] = useState<Line[]>([]);
  const [payment, setPayment] = useState<PaymentMethod | null>(null);
  const [giveStamp, setGiveStamp] = useState(true);
  const [extraOpen, setExtraOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [success, setSuccess] = useState<string>();
  const [pending, start] = useTransition();

  const total = useMemo(() => lines.reduce((n, l) => n + l.unitPriceCents * l.quantity, 0), [lines]);
  const complete = !!customer && loyalty.enabled && customer.stamps >= loyalty.total;

  function addService(s: ServiceOption) {
    setSuccess(undefined);
    setLines((ls) => {
      const found = ls.find((l) => l.serviceId === s.id);
      if (found) return ls.map((l) => (l === found ? { ...l, quantity: Math.min(99, l.quantity + 1) } : l));
      return [...ls, { key: s.id, serviceId: s.id, description: s.name, unitPriceCents: s.priceCents, quantity: 1 }];
    });
  }

  function changeQty(key: string, delta: number) {
    setLines((ls) =>
      ls.flatMap((l) => {
        if (l.key !== key) return [l];
        const q = l.quantity + delta;
        return q <= 0 ? [] : [{ ...l, quantity: Math.min(99, q) }];
      }),
    );
  }

  function addExtra(form: FormData) {
    const description = String(form.get("description") ?? "").trim();
    const cents = parseBRL(String(form.get("value") ?? ""));
    if (description.length < 2 || !cents) return;
    setLines((ls) => [
      ...ls,
      { key: crypto.randomUUID(), serviceId: null, description, unitPriceCents: cents, quantity: 1 },
    ]);
    setExtraOpen(false);
  }

  function submit() {
    setError(undefined);
    setSuccess(undefined);
    if (!lines.length) return setError("Escolha pelo menos um serviço ou item.");
    if (!payment) return setError("Escolha a forma de pagamento.");
    const who = customer?.name;
    start(async () => {
      const r = await registerSaleAction({
        customerId: customer?.id ?? null,
        items: lines.map((l) =>
          l.serviceId
            ? { serviceId: l.serviceId, quantity: l.quantity }
            : { description: l.description, unitPriceCents: l.unitPriceCents, quantity: l.quantity },
        ),
        paymentMethod: payment,
        giveStamp: !!customer && loyalty.enabled && giveStamp,
      });
      if (!r.ok) return setError(r.error);
      const { data } = r;
      let msg = `Venda de ${formatBRL(data.totalCents)} registrada${who ? ` para ${who}` : ""}.`;
      if (data.stamped) msg += ` Carimbo ${data.stamps} de ${loyalty.total}.`;
      if (data.cardComplete) msg += ` Cartão completo: ${loyalty.reward}!`;
      setSuccess(msg);
      setLines([]);
      setCustomer(null);
      setGiveStamp(true);
    });
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1fr_360px]">
      <div className="flex flex-col gap-6">
        <Card>
          <CardHeader title="Cliente" />
          {canPickCustomer ? (
            <CustomerPicker
              value={customer}
              onChange={(c) => {
                setCustomer(c);
                setSuccess(undefined);
              }}
              canCreate={canCreateCustomer}
              loyaltyTotal={loyalty.enabled ? loyalty.total : null}
            />
          ) : (
            <p className="text-sm text-text-2">Venda sem cliente.</p>
          )}
          {customer && loyalty.enabled ? (
            <div className="mt-4 border-t border-border pt-4">
              <StampCard stamps={customer.stamps} total={loyalty.total} reward={loyalty.reward} />
              {complete ? (
                <div className="mt-3">
                  {canRedeem ? (
                    <RedeemButton
                      customerId={customer.id}
                      reward={loyalty.reward}
                      onDone={() => {
                        setCustomer({ ...customer, stamps: customer.stamps - loyalty.total });
                        setSuccess(`Brinde entregue para ${customer.name}. O cartão voltou a zero.`);
                      }}
                    />
                  ) : (
                    <p className="text-sm text-text-2">Cartão completo. Chame o dono ou gerente para entregar o brinde.</p>
                  )}
                </div>
              ) : null}
            </div>
          ) : null}
        </Card>

        <Card>
          <CardHeader
            title="Serviços"
            action={
              <Button variant="ghost" size="sm" onClick={() => setExtraOpen(true)}>
                <PlusCircle aria-hidden className="size-4" />
                Item avulso
              </Button>
            }
          />
          {services.length === 0 ? (
            <p className="text-sm text-text-2">Nenhum serviço cadastrado. O dono cadastra em Ajustes.</p>
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {services.map((s) => {
                const qty = lines.find((l) => l.serviceId === s.id)?.quantity ?? 0;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => addService(s)}
                    aria-label={`Adicionar ${s.name}, ${formatBRL(s.priceCents)}`}
                    className={cn(
                      "relative flex min-h-[72px] flex-col items-start justify-between rounded-md border px-3 py-2.5 text-left transition-colors duration-100",
                      qty
                        ? "border-accent bg-accent-soft"
                        : "border-border-strong bg-surface hover:border-text-3 hover:bg-surface-2",
                    )}
                  >
                    <span className="font-medium leading-snug">{s.name}</span>
                    <span className="tabular text-sm text-text-2">{formatBRL(s.priceCents)}</span>
                    {qty ? (
                      <span className="tabular absolute right-2 top-2 grid size-6 place-items-center rounded-full bg-accent text-xs font-semibold text-on-accent">
                        {qty}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      <Card className="lg:sticky lg:top-6">
        <CardHeader title="Resumo" />
        {lines.length === 0 ? (
          <p className="text-sm text-text-2">Toque nos serviços para adicionar.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {lines.map((l) => (
              <li key={l.key} className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px]">{l.description}</p>
                  <p className="tabular text-sm text-text-2">{formatBRL(l.unitPriceCents * l.quantity)}</p>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => changeQty(l.key, -1)}
                    aria-label={l.quantity === 1 ? `Remover ${l.description}` : `Diminuir ${l.description}`}
                    className="grid size-9 place-items-center rounded-md border border-border-strong hover:bg-surface-2"
                  >
                    {l.quantity === 1 ? <Trash2 aria-hidden className="size-4" /> : <Minus aria-hidden className="size-4" />}
                  </button>
                  <span className="tabular w-6 text-center font-medium" aria-label={`Quantidade ${l.quantity}`}>
                    {l.quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() => changeQty(l.key, 1)}
                    aria-label={`Aumentar ${l.description}`}
                    className="grid size-9 place-items-center rounded-md border border-border-strong hover:bg-surface-2"
                  >
                    <Plus aria-hidden className="size-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        <fieldset className="mt-5">
          <legend className="mb-2 text-sm font-medium">Pagamento</legend>
          <div className="grid grid-cols-3 gap-2">
            {PAYMENT_OPTIONS.map((p) => (
              <label
                key={p.value}
                className={cn(
                  "flex h-10 cursor-pointer items-center justify-center rounded-md border text-sm font-medium has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus",
                  payment === p.value
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-border-strong text-text-2 hover:bg-surface-2",
                )}
              >
                <input
                  type="radio"
                  name="payment"
                  value={p.value}
                  checked={payment === p.value}
                  onChange={() => setPayment(p.value)}
                  className="sr-only"
                />
                {p.label}
              </label>
            ))}
          </div>
        </fieldset>

        {customer && loyalty.enabled ? (
          <CheckboxField
            className="mt-4"
            checked={giveStamp && !complete}
            disabled={complete}
            onChange={(e) => setGiveStamp(e.target.checked)}
            label={
              <span className="inline-flex items-center gap-1.5">
                <Stamp aria-hidden className="size-4 text-accent" />
                Dar carimbo
              </span>
            }
            hint={complete ? "Cartão já completo: entregue o brinde para recomeçar." : undefined}
          />
        ) : null}

        <div className="mt-5 flex items-baseline justify-between border-t border-border pt-4">
          <span className="text-text-2">Total</span>
          <span className="tabular text-2xl font-semibold">{formatBRL(total)}</span>
        </div>

        <div className="mt-4 flex flex-col gap-3" aria-live="polite">
          {error ? <Alert tone="danger">{error}</Alert> : null}
          {success ? <Alert tone="success">{success}</Alert> : null}
        </div>

        <Button size="lg" className="mt-4" onClick={submit} disabled={pending}>
          {pending ? "Registrando…" : "Registrar venda"}
        </Button>
      </Card>

      <Dialog open={extraOpen} onClose={() => setExtraOpen(false)} title="Item avulso">
        <form action={addExtra} className="flex flex-col gap-4">
          <TextField label="Descrição" name="description" required minLength={2} maxLength={60} autoComplete="off" />
          <TextField
            label="Valor"
            name="value"
            required
            inputMode="decimal"
            placeholder="0,00"
            autoComplete="off"
            pattern="^\s*(R\$)?\s*\d{1,3}(\.\d{3})*(,\d{1,2})?\s*$|^\s*\d+([.,]\d{1,2})?\s*$"
            title="Ex.: 25,90"
          />
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setExtraOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit">Adicionar</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
