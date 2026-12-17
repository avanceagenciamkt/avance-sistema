"use client";

import { PlusCircle, Stamp } from "lucide-react";
import { useState, useTransition } from "react";
import { registerSaleAction, type CustomerOption } from "@/app/actions/balcao";
import { formatBRL } from "@/lib/money";
import type { PaymentMethod } from "@/server/db/schema";
import { Button } from "@/ui/button";
import { CheckboxField, SelectField } from "@/ui/field";
import { StampCard } from "@/ui/stamp-card";
import { Alert, Card, CardHeader } from "@/ui/surface";
import { CartLines, ExtraItemDialog, PaymentPicker, ServiceGrid, useCart, type ServiceOption } from "./cart";
import { CustomerPicker } from "./customer-picker";
import { RedeemButton } from "./redeem-button";

type Loyalty = { enabled: boolean; total: number; reward: string };

export function Counter({
  services,
  professionals,
  loyalty,
  canRedeem,
  canCreateCustomer,
  canPickCustomer,
  initialCustomer,
}: {
  services: ServiceOption[];
  professionals: Array<{ id: string; name: string }>;
  loyalty: Loyalty;
  canRedeem: boolean;
  canCreateCustomer: boolean;
  canPickCustomer: boolean;
  initialCustomer: CustomerOption | null;
}) {
  const cart = useCart();
  const [customer, setCustomer] = useState<CustomerOption | null>(initialCustomer);
  const [payment, setPayment] = useState<PaymentMethod | null>(null);
  const [professionalId, setProfessionalId] = useState("");
  const [giveStamp, setGiveStamp] = useState(true);
  const [extraOpen, setExtraOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [success, setSuccess] = useState<string>();
  const [pending, start] = useTransition();

  const complete = !!customer && loyalty.enabled && customer.stamps >= loyalty.total;

  function submit() {
    setError(undefined);
    setSuccess(undefined);
    if (!cart.lines.length) return setError("Escolha pelo menos um serviço ou item.");
    if (!payment) return setError("Escolha a forma de pagamento.");
    const who = customer?.name;
    start(async () => {
      const r = await registerSaleAction({
        customerId: customer?.id ?? null,
        items: cart.payload,
        paymentMethod: payment,
        giveStamp: !!customer && loyalty.enabled && giveStamp,
        professionalId: professionalId || null,
      });
      if (!r.ok) return setError(r.error);
      const { data } = r;
      let msg = `Venda de ${formatBRL(data.totalCents)} registrada${who ? ` para ${who}` : ""}.`;
      if (data.stamped) msg += ` Carimbo ${data.stamps} de ${loyalty.total}.`;
      if (data.cardComplete) msg += ` Cartão completo: ${loyalty.reward}!`;
      setSuccess(msg);
      cart.clear();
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
            <ServiceGrid
              services={services}
              lines={cart.lines}
              onAdd={(s) => {
                setSuccess(undefined);
                cart.addService(s);
              }}
            />
          )}
        </Card>
      </div>

      <Card className="lg:sticky lg:top-6">
        <CardHeader title="Resumo" />
        <CartLines lines={cart.lines} onQty={cart.changeQty} empty="Toque nos serviços para adicionar." />

        {professionals.length ? (
          <SelectField
            className="mt-5"
            label="Profissional"
            value={professionalId}
            onChange={(e) => setProfessionalId(e.target.value)}
            options={[{ value: "", label: "Não informar" }, ...professionals.map((p) => ({ value: p.id, label: p.name }))]}
          />
        ) : null}

        <div className="mt-5">
          <PaymentPicker value={payment} onChange={setPayment} />
        </div>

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
          <span className="tabular text-2xl font-semibold">{formatBRL(cart.total)}</span>
        </div>

        <div className="mt-4 flex flex-col gap-3" aria-live="polite">
          {error ? <Alert tone="danger">{error}</Alert> : null}
          {success ? <Alert tone="success">{success}</Alert> : null}
        </div>

        <Button size="lg" className="mt-4" onClick={submit} disabled={pending}>
          {pending ? "Registrando…" : "Registrar venda"}
        </Button>
      </Card>

      <ExtraItemDialog open={extraOpen} onClose={() => setExtraOpen(false)} onAdd={cart.addExtra} />
    </div>
  );
}
