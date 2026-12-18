"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { availabilityAction, bookAction } from "@/app/actions/agendar";
import { cn } from "@/lib/cn";
import { formatLongDay } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { Button } from "@/ui/button";
import { DayTimePicker, option, type OpenDay } from "@/ui/day-time-picker";
import { TextAreaField, TextField } from "@/ui/field";
import { Alert } from "@/ui/surface";

type Service = { id: string; name: string; priceCents: number; durationMin: number };

const ANY = "";
function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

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
            <DayTimePicker
              days={days!}
              day={day}
              time={time}
              onDay={(d) => {
                setDay(d);
                setTime(undefined);
              }}
              onTime={(t) => {
                setTime(t);
                setError(undefined);
              }}
            />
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
