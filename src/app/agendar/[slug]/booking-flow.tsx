"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { availabilityAction, bookAction, type OpenDay } from "@/app/actions/agendar";
import { WEEKDAYS, weekdayOf } from "@/lib/booking";
import { cn } from "@/lib/cn";
import { formatLongDay } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { Button } from "@/ui/button";
import { TextAreaField, TextField } from "@/ui/field";
import { Alert } from "@/ui/surface";

type Service = { id: string; name: string; priceCents: number; durationMin: number };

const ANY = "";
const PERIODS = [
  { label: "Manhã", from: "00:00", to: "12:00" },
  { label: "Tarde", from: "12:00", to: "18:00" },
  { label: "Noite", from: "18:00", to: "24:00" },
];

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

const option = (active: boolean) =>
  cn(
    "rounded-md border transition-colors duration-100",
    active ? "border-accent bg-accent-soft ring-1 ring-accent" : "border-border-strong bg-surface hover:bg-surface-2",
  );

/** Serviço → profissional → dia → horário → dados. Cada passo aparece quando o anterior é respondido. */
export function BookingFlow({
  slug,
  services,
  professionals,
  autoConfirm,
}: {
  slug: string;
  services: Service[];
  professionals: Array<{ id: string; name: string }>;
  autoConfirm: boolean;
}) {
  const router = useRouter();
  const [serviceId, setServiceId] = useState<string>();
  const [pro, setPro] = useState(ANY);
  const [days, setDays] = useState<OpenDay[]>();
  const [day, setDay] = useState<string>();
  const [time, setTime] = useState<string>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [pending, start] = useTransition();
  const request = useRef(0);
  const details = useRef<HTMLDivElement>(null);
  // No celular o formulário nasce abaixo da tela: leva a pessoa até ele.
  useEffect(() => {
    if (time) details.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [time]);
  const service = services.find((s) => s.id === serviceId);
  const times = days?.find((d) => d.day === day)?.times ?? [];

  async function load(nextService: string, nextPro: string, keepDay?: string) {
    const n = ++request.current;
    setServiceId(nextService);
    setPro(nextPro);
    setTime(undefined);
    setLoading(true);
    const r = await availabilityAction(slug, { serviceId: nextService, professionalId: nextPro || null }).catch(() => null);
    // Trocou de serviço antes da resposta: vale só a última escolha.
    if (n !== request.current) return;
    setLoading(false);
    if (!r?.ok) {
      setDays(undefined);
      setError(r ? r.error : "Sem conexão. Confira a internet e tente de novo.");
      return;
    }
    if (!keepDay) setError(undefined);
    setDays(r.data);
    const keep = r.data.find((d) => d.day === (keepDay ?? day) && d.times.length);
    setDay((keep ?? r.data.find((d) => d.times.length))?.day);
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!serviceId || !day || !time) return;
    const f = new FormData(e.currentTarget);
    setError(undefined);
    start(async () => {
      const r = await bookAction(slug, {
        serviceId,
        professionalId: pro || null,
        day,
        time,
        name: String(f.get("name") ?? ""),
        phone: String(f.get("phone") ?? ""),
        notes: String(f.get("notes") ?? ""),
      }).catch(() => null);
      if (!r) return setError("Sem conexão. Confira a internet e tente de novo.");
      if (!r.ok) {
        setError(r.error);
        // Alguém pegou o horário: mostra os que sobraram no mesmo dia.
        if (r.error.includes("ocupado")) await load(serviceId, pro, day);
        return;
      }
      router.push(`/agendar/${slug}/horario/${r.data.token}`);
    });
  }

  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-2xl font-semibold tracking-tight">Marque o seu horário</h1>

      <Step title="Qual serviço?">
        <div className="flex flex-col gap-2">
          {services.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={s.id === serviceId}
              onClick={() => load(s.id, pro)}
              className={cn(option(s.id === serviceId), "flex items-center justify-between gap-4 px-4 py-3 text-left")}
            >
              <span>
                <span className="block font-medium">{s.name}</span>
                <span className="block text-sm text-text-2">{s.durationMin} min</span>
              </span>
              <span className="tabular shrink-0 font-medium">{formatBRL(s.priceCents)}</span>
            </button>
          ))}
        </div>
      </Step>

      {serviceId && professionals.length > 1 ? (
        <Step title="Com quem?">
          <div className="flex flex-wrap gap-2">
            {[{ id: ANY, name: "Sem preferência" }, ...professionals].map((p) => (
              <button
                key={p.id || "any"}
                type="button"
                aria-pressed={p.id === pro}
                onClick={() => load(serviceId, p.id)}
                className={cn(option(p.id === pro), "h-11 px-4 font-medium")}
              >
                {p.name}
              </button>
            ))}
          </div>
        </Step>
      ) : null}

      {serviceId && (days || loading) ? (
        <Step title="Que dia e horário?">
          {loading ? (
            <p role="status" className="py-4 text-text-2">
              Buscando horários…
            </p>
          ) : !day ? (
            <Alert>Nenhum horário livre{pro ? " com este profissional" : ""} nos próximos dias.</Alert>
          ) : (
            <>
              <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-3">
                {days!.map((d) => (
                  <button
                    key={d.day}
                    type="button"
                    disabled={!d.times.length}
                    aria-pressed={d.day === day}
                    aria-label={formatLongDay(d.day)}
                    onClick={() => {
                      setDay(d.day);
                      setTime(undefined);
                    }}
                    className={cn(option(d.day === day), "flex w-16 shrink-0 flex-col items-center py-2 disabled:opacity-40")}
                  >
                    <span className="text-xs text-text-2">{WEEKDAYS[weekdayOf(d.day)].slice(0, 3)}</span>
                    <span className="tabular text-lg font-semibold leading-tight">{d.day.slice(8)}</span>
                    <span className="tabular text-xs text-text-2">/{d.day.slice(5, 7)}</span>
                  </button>
                ))}
              </div>
              <p className="mb-3 mt-1 font-medium">{formatLongDay(day)}</p>
              <div className="flex flex-col gap-4">
                {PERIODS.map((p) => {
                  const list = times.filter((t) => t >= p.from && t < p.to);
                  return list.length ? (
                    <div key={p.label}>
                      <p className="mb-2 text-sm text-text-2">{p.label}</p>
                      <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                        {list.map((t) => (
                          <button
                            key={t}
                            type="button"
                            aria-pressed={t === time}
                            onClick={() => {
                              setTime(t);
                              setError(undefined);
                            }}
                            className={cn(option(t === time), "tabular h-11 text-center font-medium")}
                          >
                            {t}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null;
                })}
              </div>
            </>
          )}
        </Step>
      ) : null}

      {service && day && time && !loading ? (
        <div ref={details} className="scroll-mt-4">
        <Step title="Seus dados">
          <form onSubmit={submit} noValidate className="flex flex-col gap-4">
            <TextField label="Nome" name="name" autoComplete="name" maxLength={80} required />
            <TextField label="WhatsApp" name="phone" type="tel" inputMode="tel" autoComplete="tel-national" placeholder="(11) 98765-4321" required />
            <TextAreaField label="Observação (opcional)" name="notes" rows={2} maxLength={200} />
            <div className="rounded-md bg-surface-2 px-4 py-3">
              <p className="font-medium">
                {formatLongDay(day)} às {time}
              </p>
              <p className="text-sm text-text-2">
                {service.name} · {formatBRL(service.priceCents)}, pago na loja
                {pro ? ` · com ${professionals.find((p) => p.id === pro)?.name}` : ""}
              </p>
            </div>
            {error ? <Alert tone="danger">{error}</Alert> : null}
            <Button type="submit" size="lg" disabled={pending}>
              {pending ? "Marcando…" : autoConfirm ? "Marcar horário" : "Pedir este horário"}
            </Button>
            <p className="text-sm text-text-2">
              {autoConfirm ? "" : "A loja confirma o seu pedido. "}Seu nome e telefone ficam só com a loja, para cuidar deste atendimento.
            </p>
          </form>
        </Step>
        </div>
      ) : error ? (
        <Alert tone="danger">{error}</Alert>
      ) : null}
    </div>
  );
}
