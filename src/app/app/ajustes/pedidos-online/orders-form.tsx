"use client";

import { useState, useTransition } from "react";
import { saveOrderSettingsAction } from "@/app/actions/pedidos-online";
import { MAX_DAYS_OPTIONS, NOTICE_OPTIONS, SLOT_OPTIONS, type WeekHours } from "@/lib/booking";
import { Button } from "@/ui/button";
import { CheckboxField, SelectField, TextAreaField, TextField } from "@/ui/field";
import { Alert, Card, CardHeader } from "@/ui/surface";
import { HoursCard, LinkCard } from "../link-cards";
import { PhotoPicker } from "./photo-picker";

type Values = {
  enabled: boolean;
  slug: string;
  hours: WeekHours;
  slotMin: number;
  minNoticeMin: number;
  maxDays: number;
  autoConfirm: boolean;
  contactPhone: string;
  pickup: boolean;
  delivery: boolean;
  deliveryFee: string;
  deliveryArea: string;
  minOrder: string;
  maxPerSlot: number | null;
  products: Array<{ id: string; online: boolean; description: string }>;
};

export function OrdersForm({
  initial,
  saved,
  names,
  photos,
}: {
  initial: Values;
  saved: boolean;
  names: Record<string, string>;
  photos: Record<string, string>;
}) {
  const [v, setV] = useState(initial);
  // O que está no ar agora: o link só aparece para o que já foi salvo.
  const [live, setLive] = useState(saved && initial.enabled ? initial.slug : null);
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string }>();
  const [pending, start] = useTransition();
  const set = (patch: Partial<Values>) => {
    setV((old) => ({ ...old, ...patch }));
    setMsg(undefined);
  };
  const setProduct = (id: string, patch: Partial<Values["products"][number]>) =>
    set({ products: v.products.map((p) => (p.id === id ? { ...p, ...patch } : p)) });

  function save() {
    setMsg(undefined);
    start(async () => {
      const r = await saveOrderSettingsAction(v);
      if (!r.ok) return setMsg({ tone: "danger", text: r.error });
      setLive(v.enabled ? v.slug.trim().toLowerCase() : null);
      setMsg({ tone: "success", text: v.enabled ? "Salvo. O link está no ar." : "Salvo. O link está desligado." });
    });
  }

  return (
    <>
      <LinkCard
        path="pedir"
        live={live}
        v={v}
        onChange={set}
        toggle="Receber pedidos pelo link"
        toggleHint="Desligado, o link mostra que os pedidos online não estão disponíveis."
        phoneHint="Aparece para quem pediu, no botão Falar com a loja."
      />

      <Card>
        <CardHeader
          title="Cardápio do link"
          description="A foto é salva na hora em que você escolhe. Nome e preço vêm de Ajustes, em Produtos e preços."
        />
        {v.products.length ? (
          <ul className="divide-y divide-border">
            {v.products.map((p) => (
              <li key={p.id} className="flex gap-4 py-4 first:pt-0 last:pb-0">
                <PhotoPicker serviceId={p.id} name={names[p.id]} photoId={photos[p.id] ?? null} />
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <CheckboxField
                    checked={p.online}
                    onChange={(e) => setProduct(p.id, { online: e.target.checked })}
                    label={names[p.id]}
                  />
                  {p.online ? (
                    <input
                      aria-label={`Descrição de ${names[p.id]}`}
                      placeholder="Descrição (opcional). Ex.: acompanha farofa"
                      maxLength={140}
                      value={p.description}
                      onChange={(e) => setProduct(p.id, { description: e.target.value })}
                      className="h-11 w-full rounded-md border border-border-strong bg-surface px-3 text-[15px]"
                    />
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-text-2">Cadastre os produtos em Ajustes.</p>
        )}
      </Card>

      <Card>
        <CardHeader title="Retirada e entrega" />
        <div className="flex flex-col gap-4">
          <CheckboxField checked={v.pickup} onChange={(e) => set({ pickup: e.target.checked })} label="Retirada na loja" />
          <CheckboxField checked={v.delivery} onChange={(e) => set({ delivery: e.target.checked })} label="Entrega" />
          {v.delivery ? (
            <div className="grid gap-4 sm:grid-cols-[180px_1fr] sm:items-start">
              <TextField
                label="Taxa de entrega (R$)"
                inputMode="decimal"
                placeholder="0,00"
                value={v.deliveryFee}
                onChange={(e) => set({ deliveryFee: e.target.value })}
              />
              <TextAreaField
                label="Observação sobre a entrega"
                rows={3}
                maxLength={300}
                placeholder="Ex.: Entregamos até 5 km do nosso endereço. Mais longe, consulte pelo WhatsApp."
                value={v.deliveryArea}
                onChange={(e) => set({ deliveryArea: e.target.value })}
                hint="Aparece para o cliente no cardápio e na hora de escolher a entrega. O sistema não mede a distância."
              />
            </div>
          ) : null}
        </div>
      </Card>

      <HoursCard
        hours={v.hours}
        onChange={(hours) => set({ hours })}
        description="Horários em que o cliente pode retirar ou receber."
      />

      <Card>
        <CardHeader title="Regras" />
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <SelectField
              label="Horários a cada"
              value={String(v.slotMin)}
              onChange={(e) => set({ slotMin: Number(e.target.value) })}
              options={SLOT_OPTIONS.map((n) => ({ value: String(n), label: `${n} minutos` }))}
            />
            <SelectField
              label="Antecedência mínima"
              value={String(v.minNoticeMin)}
              onChange={(e) => set({ minNoticeMin: Number(e.target.value) })}
              options={NOTICE_OPTIONS.map((o) => ({ value: String(o.value), label: o.label }))}
            />
            <SelectField
              label="Encomendas para até"
              value={String(v.maxDays)}
              onChange={(e) => set({ maxDays: Number(e.target.value) })}
              options={MAX_DAYS_OPTIONS.map((n) => ({ value: String(n), label: `${n} dias` }))}
            />
            <TextField
              label="Pedido mínimo (R$)"
              inputMode="decimal"
              placeholder="Sem mínimo"
              value={v.minOrder}
              onChange={(e) => set({ minOrder: e.target.value })}
            />
            <TextField
              label="Pedidos por horário"
              type="number"
              inputMode="numeric"
              min={1}
              max={500}
              placeholder="Sem limite"
              value={v.maxPerSlot ?? ""}
              onChange={(e) => set({ maxPerSlot: e.target.value === "" ? null : Number(e.target.value) })}
              hint="Conta também os da equipe."
            />
          </div>
          <CheckboxField
            checked={!v.autoConfirm}
            onChange={(e) => set({ autoConfirm: !e.target.checked })}
            label="Aceitar cada pedido antes de valer"
            hint="Recomendado: o telefone do cliente não é verificado. Sem isso, o pedido já entra confirmado."
          />
        </div>
      </Card>

      <div className="flex flex-col gap-3">
        {msg ? <Alert tone={msg.tone}>{msg.text}</Alert> : null}
        <div>
          <Button onClick={save} disabled={pending}>
            {pending ? "Salvando…" : "Salvar pedidos online"}
          </Button>
        </div>
      </div>
    </>
  );
}
