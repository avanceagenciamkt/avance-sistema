"use client";

import { Check, Copy, ExternalLink } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { WEEKDAYS, type DayHours, type WeekHours } from "@/lib/booking";
import { Button, buttonClass } from "@/ui/button";
import { CheckboxField, TextField } from "@/ui/field";
import { Card, CardHeader } from "@/ui/surface";

/* Partes dos ajustes comuns ao agendamento e aos pedidos online. */

/** Semana começando na segunda, como no calendário de trabalho. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const NEW_DAY: DayHours = { open: "09:00", close: "18:00", breakStart: null, breakEnd: null };

const noSubscribe = () => () => {};

type LinkValues = { enabled: boolean; slug: string; contactPhone: string };

export function LinkCard({
  path,
  live,
  v,
  onChange,
  toggle,
  toggleHint,
  phoneHint,
}: {
  path: "agendar" | "pedir";
  /** Endereço que está no ar agora (o já salvo), ou null. */
  live: string | null;
  v: LinkValues;
  onChange: (patch: Partial<LinkValues>) => void;
  toggle: string;
  toggleHint: string;
  phoneHint: string;
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const origin = useSyncExternalStore(
    noSubscribe,
    () => window.location.origin,
    () => "",
  );
  const url = live ? `${origin}/${path}/${live}` : null;
  return (
    <Card>
      <CardHeader title="Link" />
      <div className="flex flex-col gap-4">
        <CheckboxField
          checked={v.enabled}
          onChange={(e) => onChange({ enabled: e.target.checked })}
          label={toggle}
          hint={toggleHint}
        />
        <TextField
          label="Endereço"
          value={v.slug}
          maxLength={40}
          autoCapitalize="none"
          spellCheck={false}
          onChange={(e) => onChange({ slug: e.target.value })}
          hint={`${origin.replace(/^https?:\/\//, "")}/${path}/${v.slug || "nome-da-loja"}. Se mudar depois, o link antigo para de funcionar.`}
        />
        {url ? (
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-surface-2 px-3 py-3">
            <span className="min-w-0 flex-1 basis-60 break-all font-medium">{url}</span>
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                await navigator.clipboard.writeText(url);
                setCopied(url);
              }}
            >
              {copied === url ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
              {copied === url ? "Copiado" : "Copiar"}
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
          onChange={(e) => onChange({ contactPhone: e.target.value })}
          hint={phoneHint}
        />
      </div>
    </Card>
  );
}

export function HoursCard({
  hours,
  onChange,
  description,
}: {
  hours: WeekHours;
  onChange: (hours: WeekHours) => void;
  description: string;
}) {
  const setDay = (i: number, day: DayHours | null) => onChange(hours.map((h, k) => (k === i ? day : h)));
  const firstOpen = WEEK_ORDER.find((i) => hours[i]);
  return (
    <Card>
      <CardHeader title="Horário de funcionamento" description={description} />
      <ul className="divide-y divide-border">
        {WEEK_ORDER.map((i) => {
          const h = hours[i];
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
      {firstOpen !== undefined && hours.filter(Boolean).length > 1 ? (
        <Button
          variant="secondary"
          size="sm"
          className="mt-4"
          onClick={() => onChange(hours.map((h) => (h ? { ...hours[firstOpen]! } : null)))}
        >
          Repetir o horário de {WEEKDAYS[firstOpen].toLowerCase()} nos outros dias abertos
        </Button>
      ) : null}
    </Card>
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
