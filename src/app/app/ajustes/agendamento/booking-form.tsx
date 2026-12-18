"use client";

import { Check, Copy, ExternalLink } from "lucide-react";
import { useState, useSyncExternalStore, useTransition } from "react";
import { saveBookingSettingsAction } from "@/app/actions/agendamento";
import { MAX_DAYS_OPTIONS, NOTICE_OPTIONS, SLOT_OPTIONS, WEEKDAYS, type DayHours, type WeekHours } from "@/lib/booking";
import { cn } from "@/lib/cn";
import { Button, buttonClass } from "@/ui/button";
import { CheckboxField, SelectField, TextField } from "@/ui/field";
import { Alert, Card, CardHeader } from "@/ui/surface";

type Values = {
  enabled: boolean;
  slug: string;
  hours: WeekHours;
  slotMin: number;
  minNoticeMin: number;
  maxDays: number;
  autoConfirm: boolean;
  contactPhone: string;
  serviceIds: string[];
  professionalDays: Record<string, number[]>;
};

/** Semana começando na segunda, como no calendário de trabalho. */
const ORDER = [1, 2, 3, 4, 5, 6, 0];
const NEW_DAY: DayHours = { open: "09:00", close: "18:00", breakStart: null, breakEnd: null };

const noSubscribe = () => () => {};

export function BookingForm({
  initial,
  saved,
  services,
  professionals,
}: {
  initial: Values;
  saved: boolean;
  services: Array<{ id: string; name: string; durationMin: number | null }>;
  professionals: Array<{ id: string; name: string }>;
}) {
  const [v, setV] = useState(initial);
  // O que está no ar agora: o link só aparece para o que já foi salvo.
  const [live, setLive] = useState(saved && initial.enabled ? initial.slug : null);
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string }>();
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const origin = useSyncExternalStore(
    noSubscribe,
    () => window.location.origin,
    () => "",
  );
  const set = (patch: Partial<Values>) => {
    setV((old) => ({ ...old, ...patch }));
    setMsg(undefined);
  };
  const setDay = (i: number, day: DayHours | null) => set({ hours: v.hours.map((h, k) => (k === i ? day : h)) });
  const firstOpen = ORDER.find((i) => v.hours[i]);
  const url = live ? `${origin}/agendar/${live}` : null;

  function save() {
    setMsg(undefined);
    start(async () => {
      const r = await saveBookingSettingsAction(v);
      if (!r.ok) return setMsg({ tone: "danger", text: r.error });
      setLive(v.enabled ? v.slug.trim().toLowerCase() : null);
      setCopied(false);
      setMsg({ tone: "success", text: v.enabled ? "Salvo. O link está no ar." : "Salvo. O link está desligado." });
    });
  }

  return (
    <>
      <Card>
        <CardHeader title="Link" />
        <div className="flex flex-col gap-4">
          <CheckboxField
            checked={v.enabled}
            onChange={(e) => set({ enabled: e.target.checked })}
            label="Receber agendamentos pelo link"
            hint="Desligado, o link mostra que o agendamento não está disponível."
          />
          <TextField
            label="Endereço"
            value={v.slug}
            maxLength={40}
            autoCapitalize="none"
            spellCheck={false}
            onChange={(e) => set({ slug: e.target.value })}
            hint={`${origin.replace(/^https?:\/\//, "")}/agendar/${v.slug || "nome-da-loja"}. Se mudar depois, o link antigo para de funcionar.`}
          />
          {url ? (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-surface-2 px-3 py-3">
              <span className="min-w-0 flex-1 basis-60 break-all font-medium">{url}</span>
              <Button
                variant="secondary"
                size="sm"
                onClick={async () => {
                  await navigator.clipboard.writeText(url);
                  setCopied(true);
                }}
              >
                {copied ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
                {copied ? "Copiado" : "Copiar"}
              </Button>
              <a href={url} target="_blank" rel="noreferrer" className={buttonClass("secondary", "sm")}>
                <ExternalLink aria-hidden className="size-4" />
                Abrir
              </a>
            </div>
          ) : null}
          <TextField
            label="WhatsApp da loja (opcional)"
            type="tel"
            inputMode="tel"
            value={v.contactPhone}
            onChange={(e) => set({ contactPhone: e.target.value })}
            hint="Aparece para quem marcou, no botão Falar com a loja."
          />
        </div>
      </Card>

      <Card>
        <CardHeader title="Horário de funcionamento" description="O atendimento inteiro precisa caber no expediente e fora do intervalo." />
        <ul className="divide-y divide-border">
          {ORDER.map((i) => {
            const h = v.hours[i];
            return (
              <li key={i} className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0">
                <div className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-2">
                  <CheckboxField
                    className="w-28"
                    checked={!!h}
                    onChange={(e) => setDay(i, e.target.checked ? { ...NEW_DAY } : null)}
                    label={WEEKDAYS[i]}
                  />
                  {h ? (
                    <>
                      <TimeRange
                        name={WEEKDAYS[i]}
                        from={h.open}
                        to={h.close}
                        onChange={(open, close) => setDay(i, { ...h, open, close })}
                      />
                      <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      <CheckboxField
                        checked={h.breakStart !== null}
                        onChange={(e) =>
                          setDay(i, { ...h, breakStart: e.target.checked ? "12:00" : null, breakEnd: e.target.checked ? "13:00" : null })
                        }
                        label="Intervalo"
                      />
                      {h.breakStart !== null && h.breakEnd !== null ? (
                        <TimeRange
                          name={`Intervalo de ${WEEKDAYS[i].toLowerCase()}`}
                          from={h.breakStart}
                          to={h.breakEnd}
                          onChange={(breakStart, breakEnd) => setDay(i, { ...h, breakStart, breakEnd })}
                        />
                      ) : null}
                      </span>
                    </>
                  ) : (
                    <span className="text-text-2">Fechado</span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        {firstOpen !== undefined && v.hours.filter(Boolean).length > 1 ? (
          <Button
            variant="secondary"
            size="sm"
            className="mt-4"
            onClick={() => set({ hours: v.hours.map((h) => (h ? { ...v.hours[firstOpen]! } : null)) })}
          >
            Repetir o horário de {WEEKDAYS[firstOpen].toLowerCase()} nos outros dias abertos
          </Button>
        ) : null}
      </Card>

      <Card>
        <CardHeader title="Serviços no link" />
        {services.length ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {services.map((s) => (
              <CheckboxField
                key={s.id}
                checked={v.serviceIds.includes(s.id)}
                onChange={(e) =>
                  set({ serviceIds: e.target.checked ? [...v.serviceIds, s.id] : v.serviceIds.filter((x) => x !== s.id) })
                }
                label={s.name}
                hint={s.durationMin ? `${s.durationMin} min` : "Sem duração definida: conta 30 min"}
              />
            ))}
          </div>
        ) : (
          <p className="text-text-2">Cadastre os serviços em Ajustes.</p>
        )}
      </Card>

      {professionals.length ? (
        <Card>
          <CardHeader title="Dias de cada profissional" description="Sem nenhum dia marcado, a pessoa não aparece no link." />
          <ul className="flex flex-col gap-4">
            {professionals.map((p) => {
              const days = v.professionalDays[p.id] ?? [];
              return (
                <li key={p.id}>
                  <p className="mb-2 font-medium">{p.name}</p>
                  <div className="flex flex-wrap gap-2">
                    {ORDER.map((i) => {
                      const on = days.includes(i);
                      return (
                        <button
                          key={i}
                          type="button"
                          aria-pressed={on}
                          aria-label={`${p.name}: ${WEEKDAYS[i]}`}
                          onClick={() =>
                            set({ professionalDays: { ...v.professionalDays, [p.id]: on ? days.filter((d) => d !== i) : [...days, i] } })
                          }
                          className={cn(
                            "h-10 w-12 rounded-md border text-sm font-medium",
                            on ? "border-accent bg-accent-soft text-accent" : "border-border-strong bg-surface text-text-2 hover:bg-surface-2",
                          )}
                        >
                          {WEEKDAYS[i].slice(0, 3)}
                        </button>
                      );
                    })}
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      ) : null}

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
              label="Agenda aberta por"
              value={String(v.maxDays)}
              onChange={(e) => set({ maxDays: Number(e.target.value) })}
              options={MAX_DAYS_OPTIONS.map((n) => ({ value: String(n), label: `${n} dias` }))}
            />
          </div>
          <CheckboxField
            checked={!v.autoConfirm}
            onChange={(e) => set({ autoConfirm: !e.target.checked })}
            label="Aprovar cada pedido antes de valer"
            hint="O horário fica reservado até você responder na Agenda. Sem isso, entra marcado na hora."
          />
        </div>
      </Card>

      <div className="flex flex-col gap-3">
        {msg ? <Alert tone={msg.tone}>{msg.text}</Alert> : null}
        <div>
          <Button onClick={save} disabled={pending}>
            {pending ? "Salvando…" : "Salvar agendamento online"}
          </Button>
        </div>
      </div>
    </>
  );
}

function TimeRange({
  name,
  from,
  to,
  onChange,
}: {
  name: string;
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
}) {
  const input = "tabular h-11 w-[104px] rounded-md border border-border-strong bg-surface px-2 text-[15px]";
  return (
    <span className="flex items-center gap-2">
      <input type="time" step={300} aria-label={`${name}: início`} className={input} value={from} onChange={(e) => onChange(e.target.value, to)} />
      <span className="text-text-2">às</span>
      <input type="time" step={300} aria-label={`${name}: fim`} className={input} value={to} onChange={(e) => onChange(from, e.target.value)} />
    </span>
  );
}
