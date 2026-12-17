"use client";

import { PlusCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { CustomerOption } from "@/app/actions/balcao";
import { createOrderAction } from "@/app/actions/pedidos";
import { cn } from "@/lib/cn";
import { formatBRL, parseBRL } from "@/lib/money";
import { Button, LinkButton } from "@/ui/button";
import { TextAreaField, TextField } from "@/ui/field";
import { Alert, Card, CardHeader } from "@/ui/surface";
import { CartLines, ExtraItemDialog, ServiceGrid, useCart, type ServiceOption } from "../../cart";
import { CustomerPicker } from "../../customer-picker";

export function OrderForm({
  today,
  initialDay,
  services,
  canCreateCustomer,
  loyaltyTotal,
}: {
  today: string;
  initialDay: string;
  services: ServiceOption[];
  canCreateCustomer: boolean;
  loyaltyTotal: number | null;
}) {
  const router = useRouter();
  const cart = useCart();
  const [customer, setCustomer] = useState<CustomerOption | null>(null);
  const [fulfillment, setFulfillment] = useState<"pickup" | "delivery">("pickup");
  const [address, setAddress] = useState("");
  const [fee, setFee] = useState("");
  const [day, setDay] = useState(initialDay);
  const [time, setTime] = useState("12:00");
  const [notes, setNotes] = useState("");
  const [extraOpen, setExtraOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  const feeCents = fulfillment === "delivery" ? (parseBRL(fee) ?? 0) : 0;
  const total = cart.total + feeCents;

  function submit() {
    setError(undefined);
    if (!customer) return setError("Escolha o cliente.");
    if (!cart.lines.length) return setError("Adicione pelo menos um item.");
    if (fulfillment === "delivery" && fee.trim() && parseBRL(fee) === null) {
      return setError("Taxa de entrega inválida. Ex.: 8,00");
    }
    start(async () => {
      const r = await createOrderAction({
        customerId: customer.id,
        items: cart.payload,
        fulfillment,
        address,
        deliveryFee: fee,
        day,
        time,
        notes,
      });
      if (!r.ok) return setError(r.error);
      router.push(r.data.day === today ? "/app/pedidos" : `/app/pedidos?dia=${r.data.day}`);
    });
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1fr_380px]">
      <div className="flex flex-col gap-6">
        <Card>
          <CardHeader title="Cliente" />
          <CustomerPicker value={customer} onChange={setCustomer} canCreate={canCreateCustomer} loyaltyTotal={loyaltyTotal} emptyHint="Busque pelo nome ou telefone." />
        </Card>
        <Card>
          <CardHeader
            title="Itens"
            action={
              <Button variant="ghost" size="sm" onClick={() => setExtraOpen(true)}>
                <PlusCircle aria-hidden className="size-4" />
                Item avulso
              </Button>
            }
          />
          {services.length ? (
            <ServiceGrid services={services} lines={cart.lines} onAdd={cart.addService} />
          ) : (
            <p className="text-sm text-text-2">Nenhum produto cadastrado. O dono cadastra em Ajustes.</p>
          )}
        </Card>
      </div>

      <Card className="lg:sticky lg:top-6">
        <CardHeader title="Pedido" />
        <CartLines lines={cart.lines} onQty={cart.changeQty} empty="Toque nos produtos para adicionar." />

        <fieldset className="mt-5">
          <legend className="mb-2 text-sm font-medium">Como o cliente recebe</legend>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["pickup", "Retirada"],
                ["delivery", "Entrega"],
              ] as const
            ).map(([value, label]) => (
              <label
                key={value}
                className={cn(
                  "flex h-10 cursor-pointer items-center justify-center rounded-md border text-sm font-medium has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus",
                  fulfillment === value ? "border-accent bg-accent-soft text-accent" : "border-border-strong text-text-2 hover:bg-surface-2",
                )}
              >
                <input
                  type="radio"
                  name="fulfillment"
                  value={value}
                  checked={fulfillment === value}
                  onChange={() => setFulfillment(value)}
                  className="sr-only"
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>

        {fulfillment === "delivery" ? (
          <div className="mt-4 flex flex-col gap-4">
            <TextAreaField
              label="Endereço de entrega"
              rows={2}
              maxLength={200}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Rua, número, bairro, referência"
            />
            <TextField
              label="Taxa de entrega (R$)"
              inputMode="decimal"
              placeholder="0,00"
              value={fee}
              onChange={(e) => setFee(e.target.value)}
              autoComplete="off"
            />
          </div>
        ) : null}

        <div className="mt-4 grid grid-cols-[1fr_120px] gap-3">
          <TextField label="Data" type="date" min={today} value={day} onChange={(e) => setDay(e.target.value)} required />
          <TextField label="Horário" type="time" step={300} value={time} onChange={(e) => setTime(e.target.value)} required />
        </div>
        <TextAreaField
          className="mt-4"
          label="Observação"
          rows={2}
          maxLength={300}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Ex.: frango bem passado, sem farofa"
        />

        <div className="mt-5 flex items-baseline justify-between border-t border-border pt-4">
          <span className="text-text-2">Total</span>
          <span className="tabular text-2xl font-semibold">{formatBRL(total)}</span>
        </div>

        <div className="mt-4" aria-live="polite">
          {error ? <Alert tone="danger">{error}</Alert> : null}
        </div>

        <div className="mt-4 flex gap-3">
          <LinkButton href="/app/pedidos" variant="secondary" className="flex-1">
            Voltar
          </LinkButton>
          <Button size="lg" className="flex-[2]" onClick={submit} disabled={pending}>
            {pending ? "Salvando…" : "Registrar pedido"}
          </Button>
        </div>
      </Card>

      <ExtraItemDialog open={extraOpen} onClose={() => setExtraOpen(false)} onAdd={cart.addExtra} />
    </div>
  );
}
