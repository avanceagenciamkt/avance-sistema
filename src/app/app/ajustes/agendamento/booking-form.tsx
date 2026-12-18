"use client";

import { useState, useTransition } from "react";
import { saveBookingSettingsAction } from "@/app/actions/agendamento";
import { MAX_DAYS_OPTIONS, NOTICE_OPTIONS, SLOT_OPTIONS, WEEKDAYS, type WeekHours } from "@/lib/booking";
import { cn } from "@/lib/cn";
import { Button } from "@/ui/button";
import { CheckboxField, SelectField } from "@/ui/field";
import { Alert, Card, CardHeader } from "@/ui/surface";
import { HoursCard, LinkCard, WEEK_ORDER } from "../link-cards";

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
  const [pending, start] = useTransition();
  const set = (patch: Partial<Values>) => {
    setV((old) => ({ ...old, ...patch }));
    setMsg(undefined);
  };

  function save() {
    setMsg(undefined);
    start(async () => {
      const r = await saveBookingSettingsAction(v);
      if (!r.ok) return setMsg({ tone: "danger", text: r.error });
      setLive(v.enabled ? v.slug.trim().toLowerCase() : null);
      setMsg({ tone: "success", text: v.enabled ? "Salvo. O link está no ar." : "Salvo. O link está desligado." });
    });
  }

  return (
    <>
      <LinkCard
        path="agendar"
        live={live}
        v={v}
        onChange={set}
        toggle="Receber agendamentos pelo link"
        toggleHint="Desligado, o link mostra que o agendamento não está disponível."
        phoneHint="Aparece para quem marcou, no botão Falar com a loja."
      />

      <HoursCard
        hours={v.hours}
        onChange={(hours) => set({ hours })}
        description="O atendimento inteiro precisa caber no expediente e fora do intervalo."
      />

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
                    {WEEK_ORDER.map((i) => {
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
