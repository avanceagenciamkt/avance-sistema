"use client";

import { FolderPlus, MessageCircle, Phone, Repeat, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  addLeadEventAction,
  convertLeadAction,
  deleteLeadAction,
  moveLeadAction,
} from "@/app/actions/agencia";
import { LEAD_STAGE_INFO, leadTemperature } from "@/lib/agency-labels";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/dates";
import { whatsappLink } from "@/lib/phone";
import { LEAD_STAGES, type LeadEventType, type LeadStage } from "@/server/db/schema";
import { Button, buttonClass, LinkButton } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { SelectField, TextAreaField, TextField } from "@/ui/field";
import { Alert, Badge, Card, CardHeader, PageHeader } from "@/ui/surface";
import { LeadForm, type LeadFormValues } from "../lead-form";

type EventView = {
  id: string;
  type: LeadEventType;
  text: string | null;
  fromStage: LeadStage | null;
  toStage: LeadStage | null;
  at: string;
};

const EVENT_LABEL: Record<LeadEventType, string> = {
  nota: "Anotação",
  ligacao: "Ligação",
  reuniao: "Reunião",
  mensagem: "Mensagem",
  etapa: "Etapa",
};

export function LeadDetail({
  lead,
  values,
  events,
  today,
  seeMoney,
  storeName,
}: {
  lead: {
    id: string;
    name: string;
    company: string | null;
    phone: string | null;
    stage: LeadStage;
    lostReason: string | null;
    customerId: string | null;
    score: number;
  };
  values: LeadFormValues;
  events: EventView[];
  today: string;
  seeMoney: boolean;
  storeName: string;
}) {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const [lostOpen, setLostOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const temp = leadTemperature(lead.score);
  const first = lead.name.split(" ")[0];

  function move(stage: LeadStage) {
    if (stage === "perdido") return setLostOpen(true);
    setError(undefined);
    start(async () => {
      if (stage === "ganho") {
        const r = await convertLeadAction(lead.id);
        if (!r.ok) setError(r.error);
        return;
      }
      const r = await moveLeadAction(lead.id, stage);
      if (!r.ok) setError(r.error);
    });
  }

  return (
    <>
      <PageHeader
        back={{ href: "/app/crm", label: "CRM" }}
        title={lead.company || lead.name}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            {lead.company ? <span>{lead.name}</span> : null}
            <Badge tone={temp.tone}>{temp.label}</Badge>
            <Badge tone={lead.stage === "ganho" ? "success" : lead.stage === "perdido" ? "danger" : "info"}>
              {LEAD_STAGE_INFO[lead.stage].label}
            </Badge>
          </span>
        }
        action={
          lead.phone ? (
            <div className="flex gap-2">
              <a
                href={whatsappLink(lead.phone, `Olá, ${first}! Aqui é da ${storeName}.`)}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClass("secondary")}
              >
                <MessageCircle aria-hidden className="size-[18px]" />
                WhatsApp
              </a>
              <a href={`tel:+55${lead.phone}`} className={buttonClass("secondary")}>
                <Phone aria-hidden className="size-[18px]" />
                Ligar
              </a>
            </div>
          ) : null
        }
      />

      {/* Funil */}
      <Card className="mb-6">
        <CardHeader title="Etapa da relação" description="Toque na etapa em que o lead está agora. Cada mudança fica no histórico." />
        <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {LEAD_STAGES.map((s) => {
            const current = lead.stage === s;
            return (
              <li key={s}>
                <button
                  type="button"
                  disabled={pending || current}
                  onClick={() => move(s)}
                  aria-current={current ? "step" : undefined}
                  className={cn(
                    "flex h-full min-h-11 w-full flex-col justify-center rounded-md border px-3 py-2 text-left text-sm transition-colors",
                    current
                      ? s === "ganho"
                        ? "border-success bg-success-soft font-semibold text-success"
                        : s === "perdido"
                          ? "border-danger bg-danger-soft font-semibold text-danger"
                          : "border-accent bg-accent-soft font-semibold text-accent"
                      : "border-border-strong hover:bg-surface-2",
                  )}
                >
                  {LEAD_STAGE_INFO[s].label}
                </button>
              </li>
            );
          })}
        </ol>
        {lead.stage === "perdido" && lead.lostReason ? <p className="mt-3 text-sm text-text-2">Motivo: {lead.lostReason}</p> : null}
        {error ? (
          <div className="mt-3">
            <Alert tone="danger">{error}</Alert>
          </div>
        ) : null}
        {lead.customerId ? (
          <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-4">
            <LinkButton href={`/app/projetos/novo?cliente=${lead.customerId}&lead=${lead.id}`}>
              <FolderPlus aria-hidden className="size-[18px]" />
              Criar projeto
            </LinkButton>
            <LinkButton href={`/app/contratos/novo?cliente=${lead.customerId}&lead=${lead.id}`} variant="secondary">
              <Repeat aria-hidden className="size-[18px]" />
              Criar contrato mensal
            </LinkButton>
            <LinkButton href={`/app/clientes/${lead.customerId}`} variant="secondary">
              Ficha do cliente
            </LinkButton>
          </div>
        ) : null}
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <Card>
          <CardHeader title="Dados e qualificação" />
          <LeadForm id={lead.id} initial={values} today={today} seeMoney={seeMoney} onSaved={() => router.refresh()} />
          <div className="mt-6 border-t border-border pt-4">
            {confirmDelete ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-danger">Excluir o lead e todo o histórico?</p>
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" onClick={() => setConfirmDelete(false)}>
                    Voltar
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={pending}
                    onClick={() =>
                      start(async () => {
                        const r = await deleteLeadAction(lead.id);
                        if (!r.ok) return setError(r.error);
                        router.push("/app/crm");
                      })
                    }
                  >
                    Excluir
                  </Button>
                </div>
              </div>
            ) : (
              <Button variant="ghost" size="sm" className="text-danger hover:text-danger" onClick={() => setConfirmDelete(true)}>
                <Trash2 aria-hidden className="size-4" />
                Excluir lead
              </Button>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="Histórico" description="Registre cada conversa: o próximo atendente sabe onde parou." />
          <EventForm leadId={lead.id} />
          <ol className="mt-5 flex flex-col gap-4 border-l border-border pl-4">
            {events.map((e) => (
              <li key={e.id} className="relative">
                <span aria-hidden className="absolute -left-[21px] top-1.5 size-2.5 rounded-full border-2 border-surface bg-border-strong" />
                <p className="text-xs text-text-3">
                  {EVENT_LABEL[e.type]} · {formatDateTime(new Date(e.at))}
                </p>
                {e.type === "etapa" ? (
                  <p className="text-sm">
                    {e.fromStage ? `${LEAD_STAGE_INFO[e.fromStage].label} → ` : ""}
                    <span className="font-medium">{e.toStage ? LEAD_STAGE_INFO[e.toStage].label : ""}</span>
                    {e.text ? <span className="text-text-2"> · {e.text}</span> : null}
                  </p>
                ) : (
                  <p className="whitespace-pre-line text-sm">{e.text}</p>
                )}
              </li>
            ))}
          </ol>
        </Card>
      </div>

      {lostOpen ? (
        <LostDialog
          leadId={lead.id}
          onClose={() => setLostOpen(false)}
        />
      ) : null}
    </>
  );
}

function EventForm({ leadId }: { leadId: string }) {
  const [type, setType] = useState<"nota" | "ligacao" | "reuniao" | "mensagem">("ligacao");
  const [text, setText] = useState("");
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        setError(undefined);
        start(async () => {
          const r = await addLeadEventAction(leadId, { type, text });
          if (!r.ok) return setError(r.error);
          setText("");
        });
      }}
    >
      <SelectField
        label="Tipo"
        value={type}
        onChange={(e) => setType(e.target.value as typeof type)}
        options={[
          { value: "ligacao", label: "Ligação" },
          { value: "mensagem", label: "Mensagem" },
          { value: "reuniao", label: "Reunião" },
          { value: "nota", label: "Anotação" },
        ]}
      />
      <TextAreaField label="O que aconteceu" value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} required />
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button type="submit" variant="secondary" disabled={pending || text.trim().length < 2}>
        {pending ? "Registrando…" : "Registrar no histórico"}
      </Button>
    </form>
  );
}

function LostDialog({ leadId, onClose }: { leadId: string; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  return (
    <Dialog open onClose={onClose} title="Marcar como perdido">
      <div className="flex flex-col gap-4">
        <TextField
          label="Motivo"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={200}
          placeholder="Ex.: achou caro, fechou com outra agência, sem resposta"
        />
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="destructive"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await moveLeadAction(leadId, "perdido", reason);
                if (!r.ok) return setError(r.error);
                onClose();
              })
            }
          >
            Marcar como perdido
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

