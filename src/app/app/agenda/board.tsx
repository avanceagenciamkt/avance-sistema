"use client";

import { Check, CalendarPlus, MessageCircle, Stamp } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import {
  completeAppointmentAction,
  saveAppointmentAction,
  setAppointmentStatusAction,
} from "@/app/actions/agenda";
import type { CustomerOption } from "@/app/actions/balcao";
import { cn } from "@/lib/cn";
import { formatLongDay, localDay, minutesOfDay } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { whatsappLink } from "@/lib/phone";
import type { AppointmentStatus, PaymentMethod } from "@/server/db/schema";
import { Button, buttonClass } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { CheckboxField, SelectField, TextAreaField, TextField } from "@/ui/field";
import { Alert, Badge, Card, EmptyState } from "@/ui/surface";
import { PaymentPicker, type ServiceOption } from "../cart";
import { CustomerPicker } from "../customer-picker";

export type Appt = {
  id: string;
  customerId: string;
  customerName: string;
  customerPhone: string | null;
  customerStamps: number;
  professionalId: string | null;
  professionalName: string | null;
  serviceId: string | null;
  serviceName: string;
  priceCents: number;
  start: string;
  end: string;
  startMin: number;
  endMin: number;
  status: AppointmentStatus;
  notes: string | null;
  /** Marcado pelo cliente, no link público. */
  online: boolean;
  awaiting: boolean;
};

type Pro = { id: string; name: string };
type Loyalty = { enabled: boolean; total: number; reward: string };

const STATUS: Record<AppointmentStatus, { label: string; tone: "info" | "success" | "warning" | "danger" }> = {
  scheduled: { label: "Agendado", tone: "info" },
  confirmed: { label: "Confirmado", tone: "success" },
  done: { label: "Concluído", tone: "info" },
  no_show: { label: "Faltou", tone: "danger" },
  canceled: { label: "Cancelado", tone: "warning" },
};

function statusOf(a: Appt) {
  return a.awaiting ? { label: "A aprovar", tone: "warning" as const } : STATUS[a.status];
}

const SLOT = 30;
const ROW_PX = 40;
const PX_PER_MIN = ROW_PX / SLOT;

function hhmm(min: number) {
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

type FormState = {
  id: string | null;
  customer: CustomerOption | null;
  serviceId: string;
  professionalId: string;
  time: string;
  durationMin: string;
  notes: string;
};

export function AgendaBoard({
  day,
  isPast,
  nowMin,
  appts,
  professionals,
  services,
  loyalty,
  storeName,
  canCreateCustomer,
  canSell,
}: {
  day: string;
  isPast: boolean;
  nowMin: number | null;
  appts: Appt[];
  professionals: Pro[];
  services: ServiceOption[];
  loyalty: Loyalty;
  storeName: string;
  canCreateCustomer: boolean;
  canSell: boolean;
}) {
  const [form, setForm] = useState<FormState | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string>();
  const selected = appts.find((a) => a.id === selectedId) ?? null;

  // Colunas: profissionais ativos + quem aparece em agendamentos mas foi desativado.
  const columns: Array<{ id: string | null; name: string }> = professionals.length
    ? [...professionals]
    : [{ id: null, name: "Agenda" }];
  for (const a of appts) {
    if (a.professionalId && !columns.some((c) => c.id === a.professionalId)) {
      columns.push({ id: a.professionalId, name: a.professionalName ?? "Profissional" });
    }
  }

  const visible = appts.filter((a) => a.status !== "canceled");
  const canceled = appts.length - visible.length;

  function openNew(prefill: Partial<FormState> = {}) {
    setNotice(undefined);
    setForm({
      id: null,
      customer: null,
      serviceId: services[0]?.id ?? "",
      professionalId: professionals.length === 1 ? professionals[0].id : "",
      time: "09:00",
      durationMin: String(services[0]?.durationMin ?? 30),
      notes: "",
      ...prefill,
    });
  }

  function openEdit(a: Appt) {
    setSelectedId(null);
    setForm({
      id: a.id,
      customer: { id: a.customerId, name: a.customerName, phone: a.customerPhone, stamps: a.customerStamps },
      serviceId: a.serviceId ?? "",
      professionalId: a.professionalId ?? "",
      time: a.start,
      durationMin: String(a.endMin - a.startMin),
      notes: a.notes ?? "",
    });
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-text-2">
          {canceled ? `${canceled} ${canceled === 1 ? "cancelado" : "cancelados"} fora da grade.` : " "}
        </p>
        {!isPast ? (
          <Button onClick={() => openNew()} disabled={!services.length}>
            <CalendarPlus aria-hidden className="size-[18px]" />
            Novo agendamento
          </Button>
        ) : null}
      </div>

      {notice ? (
        <div className="mb-4">
          <Alert tone="success">{notice}</Alert>
        </div>
      ) : null}
      {!services.length ? (
        <div className="mb-4">
          <Alert tone="warning">Cadastre os serviços em Ajustes para poder agendar.</Alert>
        </div>
      ) : null}

      {/* Grade (tablet e computador) */}
      <Card flush className="hidden md:block">
        <Grid
          columns={columns}
          appts={visible}
          nowMin={nowMin}
          isPast={isPast}
          onSlot={(time, professionalId) => openNew({ time, professionalId: professionalId ?? "" })}
          onOpen={(a) => setSelectedId(a.id)}
        />
      </Card>

      {/* Lista (celular) */}
      <Card flush className="md:hidden">
        {visible.length === 0 ? (
          <EmptyState title="Nenhum horário marcado">Toque em Novo agendamento para marcar.</EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {visible.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  onClick={() => setSelectedId(a.id)}
                  className="flex w-full items-center gap-4 px-5 py-3.5 text-left hover:bg-surface-2"
                >
                  <span className="tabular w-12 shrink-0 font-semibold">{a.start}</span>
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate font-medium", a.status === "no_show" && "line-through")}>
                      {a.customerName}
                    </span>
                    <span className="block truncate text-sm text-text-2">
                      {a.serviceName}
                      {a.professionalName ? ` · ${a.professionalName}` : ""}
                    </span>
                  </span>
                  <Badge tone={statusOf(a).tone}>{statusOf(a).label}</Badge>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {form ? (
        <AppointmentForm
          key={form.id ?? "new"}
          initial={form}
          day={day}
          services={services}
          professionals={professionals}
          canCreateCustomer={canCreateCustomer}
          loyaltyTotal={loyalty.enabled ? loyalty.total : null}
          onClose={() => setForm(null)}
          onSaved={(msg) => {
            setForm(null);
            setNotice(msg);
          }}
        />
      ) : null}

      {selected ? (
        <AppointmentDetails
          key={selected.id}
          appt={selected}
          day={day}
          storeName={storeName}
          loyalty={loyalty}
          canSell={canSell}
          canEdit={!isPast}
          onClose={() => setSelectedId(null)}
          onEdit={() => openEdit(selected)}
          onDone={(msg) => {
            setSelectedId(null);
            setNotice(msg);
          }}
        />
      ) : null}
    </>
  );
}

function Grid({
  columns,
  appts,
  nowMin,
  isPast,
  onSlot,
  onOpen,
}: {
  columns: Array<{ id: string | null; name: string }>;
  appts: Appt[];
  nowMin: number | null;
  isPast: boolean;
  onSlot: (time: string, professionalId: string | null) => void;
  onOpen: (a: Appt) => void;
}) {
  const startMin = Math.min(8 * 60, ...appts.map((a) => Math.floor(a.startMin / 60) * 60));
  const endMin = Math.max(20 * 60, ...appts.map((a) => Math.ceil(a.endMin / 60) * 60));
  const slots: number[] = [];
  for (let m = startMin; m < endMin; m += SLOT) slots.push(m);
  const height = slots.length * ROW_PX;

  return (
    // Rolagem própria: o cabeçalho com os nomes fica preso no topo ao rolar as horas.
    <div className="max-h-[calc(100dvh-230px)] min-h-[420px] overflow-auto">
      <div className="min-w-[560px]" style={{ display: "grid", gridTemplateColumns: `64px repeat(${columns.length}, minmax(160px, 1fr))` }}>
        {/* Cabeçalho */}
        <div className="sticky top-0 z-10 border-b border-border bg-surface" />
        {columns.map((c) => (
          <div key={c.id ?? "none"} className="sticky top-0 z-10 border-b border-l border-border bg-surface px-3 py-3 font-medium">
            {c.name}
          </div>
        ))}

        {/* Horas */}
        <div className="relative" style={{ height }}>
          {slots.map((m, i) =>
            m % 60 === 0 ? (
              <span key={m} className={cn("tabular absolute right-2 text-xs text-text-3", i > 0 && "-translate-y-1/2")} style={{ top: i === 0 ? 2 : i * ROW_PX }}>
                {hhmm(m)}
              </span>
            ) : null,
          )}
        </div>

        {/* Colunas */}
        {columns.map((c) => (
          <div key={c.id ?? "none"} className="relative border-l border-border" style={{ height }}>
            {slots.map((m, i) => (
              <button
                key={m}
                type="button"
                disabled={isPast}
                onClick={() => onSlot(hhmm(m), c.id)}
                aria-label={`Agendar ${hhmm(m)}${c.id ? ` com ${c.name}` : ""}`}
                className={cn(
                  "absolute inset-x-0 block border-t text-left transition-colors duration-100",
                  m % 60 === 0 ? "border-border" : "border-border/50 border-dashed",
                  !isPast && "hover:bg-accent-soft/60",
                )}
                style={{ top: i * ROW_PX, height: ROW_PX }}
              />
            ))}
            {appts
              .filter((a) => (a.professionalId ?? null) === c.id)
              .map((a) => {
                const top = (a.startMin - startMin) * PX_PER_MIN;
                const h = Math.max((a.endMin - a.startMin) * PX_PER_MIN, 26);
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => onOpen(a)}
                    className={cn(
                      "absolute inset-x-1 z-[1] overflow-hidden rounded-md border-l-4 px-2 py-1 text-left text-sm shadow-card",
                      a.status === "scheduled" && (a.awaiting ? "border-warning bg-warning-soft" : "border-accent bg-accent-soft"),
                      a.status === "confirmed" && "border-success bg-success-soft",
                      a.status === "done" && "border-text-3 bg-surface-2 text-text-2",
                      a.status === "no_show" && "border-danger bg-danger-soft text-danger line-through",
                    )}
                    style={{ top: top + 1, height: h - 2 }}
                  >
                    <span className="flex items-center gap-1 font-medium leading-tight">
                      {a.status === "confirmed" ? <Check aria-hidden className="size-3.5 shrink-0 text-success" /> : null}
                      <span className="truncate">{a.customerName}</span>
                    </span>
                    {h > 34 ? (
                      <span className="block truncate text-xs text-text-2">
                        {a.start}–{a.end} · {a.serviceName}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            {nowMin !== null && nowMin >= startMin && nowMin <= endMin ? (
              <div
                aria-hidden
                className="pointer-events-none absolute inset-x-0 z-[2] border-t-2 border-danger"
                style={{ top: (nowMin - startMin) * PX_PER_MIN }}
              />
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

function AppointmentForm({
  initial,
  day,
  services,
  professionals,
  canCreateCustomer,
  loyaltyTotal,
  onClose,
  onSaved,
}: {
  initial: FormState;
  day: string;
  services: ServiceOption[];
  professionals: Pro[];
  canCreateCustomer: boolean;
  loyaltyTotal: number | null;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const [f, setF] = useState(initial);
  const [date, setDate] = useState(day);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const editing = !!f.id;

  function submit() {
    setError(undefined);
    if (!f.customer) return setError("Escolha o cliente.");
    const duration = f.durationMin ? Number(f.durationMin) : null;
    start(async () => {
      const r = await saveAppointmentAction(f.id, {
        customerId: f.customer!.id,
        serviceId: f.serviceId,
        professionalId: f.professionalId || null,
        day: date,
        time: f.time,
        durationMin: duration && Number.isFinite(duration) ? duration : null,
        notes: f.notes,
      });
      if (!r.ok) return setError(r.error);
      onSaved(`${editing ? "Remarcado" : "Agendado"}: ${f.customer!.name}, ${formatLongDay(date).toLowerCase()} às ${f.time}.`);
    });
  }

  return (
    <Dialog open onClose={onClose} title={editing ? "Remarcar" : "Novo agendamento"}>
      <div className="flex flex-col gap-4">
        {editing ? (
          <p>
            <span className="text-sm text-text-2">Cliente</span>
            <br />
            <span className="font-medium">{f.customer?.name}</span>
          </p>
        ) : (
          <div>
            <p className="mb-1.5 text-sm font-medium">Cliente</p>
            <CustomerPicker
              value={f.customer}
              onChange={(c) => setF({ ...f, customer: c })}
              canCreate={canCreateCustomer}
              loyaltyTotal={loyaltyTotal}
              emptyHint="Busque pelo nome ou telefone."
            />
          </div>
        )}
        <SelectField
          label="Serviço"
          value={f.serviceId}
          onChange={(e) => {
            const s = services.find((x) => x.id === e.target.value);
            setF({ ...f, serviceId: e.target.value, durationMin: String(s?.durationMin ?? 30) });
          }}
          options={services.map((s) => ({ value: s.id, label: `${s.name} · ${formatBRL(s.priceCents)}` }))}
        />
        {professionals.length ? (
          <SelectField
            label="Profissional"
            value={f.professionalId}
            onChange={(e) => setF({ ...f, professionalId: e.target.value })}
            options={[{ value: "", label: "Escolha…" }, ...professionals.map((p) => ({ value: p.id, label: p.name }))]}
          />
        ) : null}
        <div className="grid grid-cols-[1fr_110px_100px] gap-3">
          <TextField label="Data" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          <TextField label="Horário" type="time" step={300} value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} required />
          <TextField
            label="Minutos"
            type="number"
            min={5}
            max={600}
            step={5}
            value={f.durationMin}
            onChange={(e) => setF({ ...f, durationMin: e.target.value })}
          />
        </div>
        <TextAreaField label="Observação" rows={2} maxLength={300} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={submit} disabled={pending}>
            {pending ? "Salvando…" : editing ? "Salvar" : "Agendar"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function AppointmentDetails({
  appt: a,
  day,
  storeName,
  loyalty,
  canSell,
  canEdit,
  onClose,
  onEdit,
  onDone,
}: {
  appt: Appt;
  day: string;
  storeName: string;
  loyalty: Loyalty;
  canSell: boolean;
  canEdit: boolean;
  onClose: () => void;
  onEdit: () => void;
  onDone: (msg: string) => void;
}) {
  const [mode, setMode] = useState<"view" | "complete" | "cancel">("view");
  const [payment, setPayment] = useState<PaymentMethod | null>(null);
  const [giveStamp, setGiveStamp] = useState(true);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const open = a.status === "scheduled" || a.status === "confirmed";
  const started = day < localDay() || (day === localDay() && a.startMin <= minutesOfDay(new Date()));
  const cardComplete = loyalty.enabled && a.customerStamps >= loyalty.total;

  function act(status: "confirmed" | "canceled" | "no_show", msg: string) {
    setError(undefined);
    start(async () => {
      const r = await setAppointmentStatusAction(a.id, status);
      if (!r.ok) return setError(r.error);
      onDone(msg);
    });
  }

  function complete() {
    setError(undefined);
    if (!payment) return setError("Escolha a forma de pagamento.");
    start(async () => {
      const r = await completeAppointmentAction(a.id, { paymentMethod: payment, giveStamp: loyalty.enabled && giveStamp });
      if (!r.ok) return setError(r.error);
      let msg = `Atendimento de ${a.customerName} concluído: ${formatBRL(r.data.totalCents)}.`;
      if (r.data.stamped) msg += ` Carimbo ${r.data.stamps} de ${loyalty.total}.`;
      if (r.data.cardComplete) msg += ` Cartão completo: ${loyalty.reward}!`;
      onDone(msg);
    });
  }

  const message =
    `Olá, ${a.customerName.split(" ")[0]}! Confirmando seu horário na ${storeName}: ` +
    `${formatLongDay(day).toLowerCase()} às ${a.start}, ${a.serviceName}` +
    `${a.professionalName ? ` com ${a.professionalName}` : ""}. Podemos confirmar?`;

  return (
    <Dialog open onClose={onClose} title={`${a.start}–${a.end} · ${a.customerName}`}>
      <div className="flex flex-col gap-4">
        <dl className="grid grid-cols-[110px_1fr] gap-y-1.5 text-[15px]">
          <dt className="text-text-2">Situação</dt>
          <dd>
            <Badge tone={statusOf(a).tone}>{statusOf(a).label}</Badge>
          </dd>
          <dt className="text-text-2">Serviço</dt>
          <dd>
            {a.serviceName} · <span className="tabular">{formatBRL(a.priceCents)}</span>
          </dd>
          {a.online ? (
            <>
              <dt className="text-text-2">Origem</dt>
              <dd>Marcado pelo cliente, no link</dd>
            </>
          ) : null}
          {a.professionalName ? (
            <>
              <dt className="text-text-2">Profissional</dt>
              <dd>{a.professionalName}</dd>
            </>
          ) : null}
          {loyalty.enabled ? (
            <>
              <dt className="text-text-2">Cartão</dt>
              <dd className="tabular">
                {a.customerStamps} de {loyalty.total}
                {cardComplete ? " · brinde liberado" : ""}
              </dd>
            </>
          ) : null}
          {a.notes ? (
            <>
              <dt className="text-text-2">Observação</dt>
              <dd className="whitespace-pre-line">{a.notes}</dd>
            </>
          ) : null}
        </dl>
        <Link href={`/app/clientes/${a.customerId}`} className="text-sm font-medium text-accent hover:underline">
          Ver ficha do cliente
        </Link>

        {error ? <Alert tone="danger">{error}</Alert> : null}

        {mode === "complete" ? (
          <div className="flex flex-col gap-4 border-t border-border pt-4">
            <PaymentPicker value={payment} onChange={setPayment} name={`pay-${a.id}`} />
            {loyalty.enabled ? (
              <CheckboxField
                checked={giveStamp && !cardComplete}
                disabled={cardComplete}
                onChange={(e) => setGiveStamp(e.target.checked)}
                label={
                  <span className="inline-flex items-center gap-1.5">
                    <Stamp aria-hidden className="size-4 text-accent" />
                    Dar carimbo
                  </span>
                }
                hint={cardComplete ? "Cartão já completo: entregue o brinde na ficha do cliente." : undefined}
              />
            ) : null}
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setMode("view")}>
                Voltar
              </Button>
              <Button onClick={complete} disabled={pending}>
                {pending ? "Registrando…" : `Receber ${formatBRL(a.priceCents)}`}
              </Button>
            </div>
          </div>
        ) : mode === "cancel" ? (
          <div className="flex flex-col gap-3 border-t border-border pt-4">
            <p>Cancelar o horário de {a.customerName}? O horário fica livre para outro cliente.</p>
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setMode("view")}>
                Voltar
              </Button>
              <Button variant="destructive" onClick={() => act("canceled", `Horário de ${a.customerName} cancelado.`)} disabled={pending}>
                Cancelar horário
              </Button>
            </div>
          </div>
        ) : open ? (
          <div className="flex flex-col gap-2 border-t border-border pt-4">
            <div className="flex flex-wrap gap-2">
              {canSell ? (
                <Button onClick={() => setMode("complete")} disabled={pending}>
                  <Check aria-hidden className="size-[18px]" />
                  Concluir atendimento
                </Button>
              ) : null}
              {a.status === "scheduled" ? (
                <Button variant="secondary" onClick={() => act("confirmed", `Horário de ${a.customerName} confirmado.`)} disabled={pending}>
                  {a.awaiting ? "Aprovar horário" : "Marcar como confirmado"}
                </Button>
              ) : null}
              {a.customerPhone ? (
                <a
                  href={whatsappLink(a.customerPhone, message)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={buttonClass("secondary")}
                >
                  <MessageCircle aria-hidden className="size-[18px]" />
                  Confirmar pelo WhatsApp
                </a>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              {canEdit ? (
                <Button variant="ghost" onClick={onEdit}>
                  Remarcar
                </Button>
              ) : null}
              {started ? (
                <Button variant="ghost" onClick={() => act("no_show", `Falta de ${a.customerName} registrada.`)} disabled={pending}>
                  Cliente faltou
                </Button>
              ) : null}
              <Button variant="ghost" className="text-danger hover:text-danger" onClick={() => setMode("cancel")}>
                Cancelar horário
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}

