"use client";

import { Bike, Minus, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { orderTimesAction, placeOrderAction } from "@/app/actions/pedir";
import { cn } from "@/lib/cn";
import { formatLongDay } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { Button } from "@/ui/button";
import { DayTimePicker, option, type OpenDay } from "@/ui/day-time-picker";
import { Dialog } from "@/ui/dialog";
import { TextAreaField, TextField } from "@/ui/field";
import { Alert, Badge } from "@/ui/surface";

type Product = {
  id: string;
  name: string;
  priceCents: number;
  description: string | null;
  soldOutOn: string | null;
  photoId: string | null;
};

const MAX_QTY = 50;

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** Cardápio primeiro; ao continuar, como recebe, quando e os dados, tudo na mesma página. */
export function OrderFlow({
  slug,
  today,
  menu,
  initialDays,
  pickup,
  delivery,
  deliveryFeeCents,
  deliveryArea,
  minOrderCents,
  autoConfirm,
}: {
  slug: string;
  today: string;
  menu: Product[];
  initialDays: OpenDay[];
  pickup: boolean;
  delivery: boolean;
  deliveryFeeCents: number;
  deliveryArea: string | null;
  minOrderCents: number;
  autoConfirm: boolean;
}) {
  const router = useRouter();
  const [qty, setQty] = useState<Record<string, number>>({});
  const [checkout, setCheckout] = useState(false);
  const [fulfillment, setFulfillment] = useState<"pickup" | "delivery">(pickup ? "pickup" : "delivery");
  const [openDays, setOpenDays] = useState(initialDays);
  const [chosenDay, setChosenDay] = useState<string>();
  const [time, setTime] = useState<string>();
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const [zoom, setZoom] = useState<Product>();
  const rest = useRef<HTMLDivElement>(null);

  const items = menu.filter((p) => qty[p.id]);
  const subtotal = items.reduce((n, p) => n + p.priceCents * qty[p.id], 0);
  const count = items.reduce((n, p) => n + qty[p.id], 0);
  const fee = fulfillment === "delivery" ? deliveryFeeCents : 0;
  const total = subtotal + fee;
  const missing = Math.max(0, minOrderCents - subtotal);

  // Item que acabou hoje tira o dia de hoje das opções, sem impedir a encomenda para outro dia.
  const gone = items.filter((p) => p.soldOutOn === today);
  const days = gone.length ? openDays.map((d) => (d.day === today ? { ...d, times: [] } : d)) : openDays;
  const current = days.find((d) => d.day === chosenDay && d.times.length) ?? days.find((d) => d.times.length);
  const day = current?.day;
  const pickedTime = time && current?.times.includes(time) ? time : undefined;

  function change(id: string, by: number) {
    setError(undefined);
    setQty((q) => ({ ...q, [id]: Math.min(MAX_QTY, Math.max(0, (q[id] ?? 0) + by)) }));
  }

  function next() {
    setCheckout(true);
    // Espera a parte de baixo aparecer para levar a pessoa até ela.
    requestAnimationFrame(() => rest.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setError(undefined);
    if (missing) return setError(`Faltam ${formatBRL(missing)} em produtos para o pedido mínimo.`);
    if (!day || !pickedTime) return setError("Escolha o horário.");
    start(async () => {
      const r = await placeOrderAction(slug, {
        items: items.map((p) => ({ serviceId: p.id, quantity: qty[p.id] })),
        expectedTotalCents: total,
        fulfillment,
        address: String(f.get("address") ?? ""),
        day,
        time: pickedTime,
        name: String(f.get("name") ?? ""),
        phone: String(f.get("phone") ?? ""),
        notes: String(f.get("notes") ?? ""),
      }).catch(() => null);
      if (!r) return setError("Sem conexão. Confira a internet e tente de novo.");
      if (!r.ok) {
        setError(r.error);
        // O horário lotou: mostra os que sobraram.
        if (r.error.includes("horário")) {
          const fresh = await orderTimesAction(slug).catch(() => null);
          if (fresh?.ok) setOpenDays(fresh.data);
        }
        return;
      }
      router.push(`/pedir/${slug}/pedido/${r.data.token}`);
    });
  }

  return (
    <div className="flex flex-col gap-8">
      <section>
        <h1 className="text-2xl font-semibold tracking-tight">Faça o seu pedido</h1>
        {delivery && deliveryArea ? (
          <p className="mt-2 flex gap-2 whitespace-pre-line text-sm text-text-2">
            <Bike aria-hidden className="mt-0.5 size-4 shrink-0" />
            {deliveryArea}
          </p>
        ) : null}
        <ul className="mt-4 flex flex-col gap-2">
          {menu.map((p) => {
            const n = qty[p.id] ?? 0;
            return (
              <li
                key={p.id}
                className={cn(
                  "flex items-center gap-4 rounded-md border bg-surface",
                  p.photoId ? "p-2.5 pr-3" : "px-4 py-3",
                  n ? "border-accent" : "border-border-strong",
                )}
              >
                {p.photoId ? (
                  <button
                    type="button"
                    onClick={() => setZoom(p)}
                    aria-label={`Ver a foto de ${p.name}`}
                    className="shrink-0 rounded-md"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- já vem reduzida e em cache */}
                    <img
                      src={`/foto/${p.photoId}`}
                      alt=""
                      loading="lazy"
                      className="size-28 rounded-md bg-surface-2 object-cover"
                    />
                  </button>
                ) : null}
                <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-2">
                  <div className={cn("min-w-0", p.photoId && "basis-full")}>
                    <p className="font-medium">{p.name}</p>
                    {p.description ? <p className="text-sm text-text-2">{p.description}</p> : null}
                    <p className="tabular mt-0.5 font-medium">{formatBRL(p.priceCents)}</p>
                    {p.soldOutOn === today ? (
                      <p className="mt-1">
                        <Badge tone="warning">Acabou hoje, só para outro dia</Badge>
                      </p>
                    ) : null}
                  </div>
                  <div className={cn("flex shrink-0 items-center gap-1", p.photoId && "ml-auto")}>
                    {n ? (
                      <>
                        <Button
                          variant="secondary"
                          className="w-11 px-0"
                          aria-label={`Tirar ${p.name}`}
                          onClick={() => change(p.id, -1)}
                        >
                          <Minus aria-hidden className="size-4" />
                        </Button>
                        <span className="tabular w-8 text-center font-semibold" aria-live="polite">
                          {n}
                        </span>
                      </>
                    ) : null}
                    <Button
                      variant="secondary"
                      className="w-11 px-0"
                      aria-label={`Adicionar ${p.name}`}
                      onClick={() => change(p.id, 1)}
                    >
                      <Plus aria-hidden className="size-4" />
                    </Button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
        {minOrderCents ? (
          <p className="mt-3 text-sm text-text-2">Pedido mínimo: {formatBRL(minOrderCents)} em produtos.</p>
        ) : null}
      </section>

      {checkout && count ? (
        <div ref={rest} className="flex scroll-mt-4 flex-col gap-8">
          <Step title="Como você recebe?">
            {pickup && delivery ? (
              <div className="grid grid-cols-2 gap-2">
                {(["pickup", "delivery"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={fulfillment === v}
                    onClick={() => setFulfillment(v)}
                    className={cn(option(fulfillment === v), "px-4 py-3 text-left")}
                  >
                    <span className="block font-medium">{v === "pickup" ? "Retirar na loja" : "Receber em casa"}</span>
                    <span className="block text-sm text-text-2">
                      {v === "pickup" || !deliveryFeeCents ? "Sem taxa" : `Taxa de ${formatBRL(deliveryFeeCents)}`}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p>{pickup ? "Retirada na loja." : `Entrega em casa${fee ? `, taxa de ${formatBRL(fee)}` : ", sem taxa"}.`}</p>
            )}
            {fulfillment === "delivery" && deliveryArea ? (
              <p className="mt-2 whitespace-pre-line text-sm text-text-2">{deliveryArea}</p>
            ) : null}
          </Step>

          <Step title={fulfillment === "pickup" ? "Quando você retira?" : "Para quando?"}>
            {gone.length ? (
              <div className="mb-3">
                <Alert tone="warning">
                  {gone.map((p) => p.name).join(", ")}: acabou por hoje. Escolha outro dia ou tire do pedido.
                </Alert>
              </div>
            ) : null}
            {day ? (
              <DayTimePicker
                days={days}
                day={day}
                time={pickedTime}
                onDay={(d) => {
                  setChosenDay(d);
                  setTime(undefined);
                }}
                onTime={(t) => {
                  setChosenDay(day);
                  setTime(t);
                  setError(undefined);
                }}
              />
            ) : (
              <Alert>Nenhum horário livre nos próximos dias. Fale com a loja.</Alert>
            )}
          </Step>

          <Step title="Seus dados">
            <form onSubmit={submit} noValidate className="flex flex-col gap-4">
              <TextField label="Nome" name="name" autoComplete="name" maxLength={80} required />
              <TextField
                label="WhatsApp"
                name="phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel-national"
                placeholder="(11) 98765-4321"
                required
              />
              {fulfillment === "delivery" ? (
                <TextAreaField
                  label="Endereço de entrega"
                  name="address"
                  rows={2}
                  maxLength={200}
                  autoComplete="street-address"
                  placeholder="Rua, número, bairro e ponto de referência"
                  required
                />
              ) : null}
              <TextAreaField
                label="Observação (opcional)"
                name="notes"
                rows={2}
                maxLength={200}
                placeholder="Ex.: troco para R$ 100"
              />
              <div className="rounded-md bg-surface-2 px-4 py-3">
                <ul className="flex flex-col gap-1">
                  {items.map((p) => (
                    <li key={p.id} className="flex justify-between gap-4">
                      <span>
                        <span className="tabular">{qty[p.id]}×</span> {p.name}
                      </span>
                      <span className="tabular">{formatBRL(p.priceCents * qty[p.id])}</span>
                    </li>
                  ))}
                  {fee ? (
                    <li className="flex justify-between gap-4 text-text-2">
                      <span>Taxa de entrega</span>
                      <span className="tabular">{formatBRL(fee)}</span>
                    </li>
                  ) : null}
                </ul>
                <p className="mt-2 flex justify-between gap-4 border-t border-border-strong pt-2 font-semibold">
                  <span>Total</span>
                  <span className="tabular">{formatBRL(total)}</span>
                </p>
                <p className="mt-1 text-sm text-text-2">
                  {day && pickedTime ? `${formatLongDay(day)} às ${pickedTime}. ` : ""}
                  {fulfillment === "pickup" ? "Pagamento na retirada." : "Pagamento na entrega."}
                </p>
              </div>
              {error ? <Alert tone="danger">{error}</Alert> : null}
              <Button type="submit" size="lg" disabled={pending}>
                {pending ? "Enviando…" : "Enviar pedido"}
              </Button>
              <p className="text-sm text-text-2">
                {autoConfirm ? "" : "A loja confirma o seu pedido. "}Seus dados ficam só com a loja, para cuidar deste pedido.
              </p>
            </form>
          </Step>
        </div>
      ) : count ? (
        <div className="sticky bottom-4">
          <Button size="lg" className="w-full justify-between" disabled={missing > 0} onClick={next}>
            <span>
              {missing ? `Faltam ${formatBRL(missing)} para o mínimo` : `Continuar · ${count} ${count === 1 ? "item" : "itens"}`}
            </span>
            <span className="tabular">{formatBRL(subtotal)}</span>
          </Button>
        </div>
      ) : null}

      {zoom ? (
        <Dialog open onClose={() => setZoom(undefined)} title={zoom.name}>
          {/* eslint-disable-next-line @next/next/no-img-element -- já vem reduzida e em cache */}
          <img
            src={`/foto/${zoom.photoId}`}
            alt={`Foto de ${zoom.name}`}
            className="max-h-[60dvh] w-full rounded-md object-contain"
          />
          <div className="mt-4 flex items-center justify-between gap-4">
            <span className="min-w-0">
              {zoom.description ? <span className="block text-sm text-text-2">{zoom.description}</span> : null}
              <span className="tabular font-semibold">{formatBRL(zoom.priceCents)}</span>
            </span>
            <Button
              onClick={() => {
                change(zoom.id, 1);
                setZoom(undefined);
              }}
            >
              Adicionar
            </Button>
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}
