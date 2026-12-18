"use client";

import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import {
  addProjectItemsAction,
  addStepAction,
  cancelDeliverableAction,
  moveStepAction,
  receiveProjectPaymentAction,
  removeStepAction,
  setProjectStatusAction,
  setStepStatusAction,
  updateDeliverableAction,
  updateProjectAction,
  updateStepAction,
  type Result,
} from "@/app/actions/agencia";
import { STEP_STATUS_LABEL } from "@/lib/agency-labels";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/dates";
import { centsToInput, formatBRL, parseBRL } from "@/lib/money";
import type { Punctuality } from "@/server/agency";
import type { PaymentMethod, ProjectStatus, StepStatus } from "@/server/db/schema";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { SelectField, TextAreaField, TextField } from "@/ui/field";
import { Alert, Badge, Card, PageHeader } from "@/ui/surface";
import { PaymentPicker } from "../../cart";
import { DueBadge, Progress } from "../due";

type Step = {
  id: string;
  name: string;
  professionalId: string | null;
  professionalName: string | null;
  payCents: number;
  dueDate: string;
  status: StepStatus;
  state: Punctuality;
  paid: boolean;
};
type DeliverableView = { id: string; title: string; priceCents: number; dueDate: string; state: Punctuality; steps: Step[] };
type ProjectView = {
  id: string;
  title: string;
  status: ProjectStatus;
  startDate: string;
  dueDate: string;
  notes: string | null;
  priceCents: number;
  receivedCents: number;
  customerId: string;
  customerName: string;
  /** Mês de um contrato recorrente: valor fixo do pacote e vencimento da mensalidade. */
  contract: { id: string; baseCents: number; billingDueDate: string | null } | null;
};
type Opt = { id: string; name: string };

const STATUS: Record<ProjectStatus, { label: string; tone: "info" | "warning" | "success" | "danger" }> = {
  active: { label: "Em andamento", tone: "info" },
  paused: { label: "Pausado", tone: "warning" },
  done: { label: "Concluído", tone: "success" },
  canceled: { label: "Cancelado", tone: "danger" },
};

type Modal =
  | { kind: "step"; deliverable: DeliverableView; step?: Step; after?: string | null }
  | { kind: "deliverable"; deliverable: DeliverableView }
  | { kind: "project" }
  | { kind: "items" }
  | { kind: "receive" }
  | { kind: "cancel" }
  | null;

export function ProjectDetail({
  today,
  project: p,
  deliverables,
  professionals,
  services,
  seeMoney,
  canReceive,
}: {
  today: string;
  project: ProjectView;
  deliverables: DeliverableView[];
  professionals: Opt[];
  services: Array<Opt & { steps: number }>;
  seeMoney: boolean;
  canReceive: boolean;
}) {
  const [modal, setModal] = useState<Modal>(null);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [pending, start] = useTransition();

  const allSteps = deliverables.flatMap((d) => d.steps);
  const done = allSteps.filter((s) => s.status === "done").length;
  const cost = allSteps.reduce((n, s) => n + s.payCents, 0);
  const late = allSteps.filter((s) => s.state === "late").length;
  const editable = p.status === "active" || p.status === "paused";

  function act(fn: () => Promise<Result<unknown>>, ok?: string) {
    setError(undefined);
    setNotice(undefined);
    start(async () => {
      const r = await fn();
      if (!r.ok) setError(r.error);
      else if (ok) setNotice(ok);
    });
  }

  return (
    <>
      <PageHeader
        back={{ href: "/app/projetos", label: "Projetos" }}
        title={p.title}
        description={
          <>
            <Link href={`/app/clientes/${p.customerId}`} className="font-medium text-text hover:underline">
              {p.customerName}
            </Link>{" "}
            · {formatDate(p.startDate)} a {formatDate(p.dueDate)}
          </>
        }
        action={
          <div className="flex flex-wrap gap-2">
            {canReceive && p.status !== "canceled" ? <Button onClick={() => setModal({ kind: "receive" })}>Registrar recebimento</Button> : null}
            {p.status !== "canceled" ? (
              <Button variant="secondary" onClick={() => setModal({ kind: "items" })}>
                <Plus aria-hidden className="size-4" />
                Serviço ou adicional
              </Button>
            ) : null}
          </div>
        }
      />

      <div className="mb-4 flex flex-col gap-3" aria-live="polite">
        {notice ? <Alert tone="success">{notice}</Alert> : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
      </div>

      <div className="mb-6 grid gap-4 lg:grid-cols-[1fr_auto]">
        <Card>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge>
            {late ? <Badge tone="danger">{late} etapa(s) atrasada(s)</Badge> : null}
            {p.contract ? (
              <Link href={`/app/contratos/${p.contract.id}`} className="text-sm font-medium text-accent hover:underline">
                Mês de contrato · ver contrato
              </Link>
            ) : null}
          </div>
          <Progress done={done} total={allSteps.length} />
          {p.notes ? <p className="mt-3 whitespace-pre-line text-sm text-text-2">{p.notes}</p> : null}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="ghost" size="sm" onClick={() => setModal({ kind: "project" })}>
              <Pencil aria-hidden className="size-4" />
              Editar projeto
            </Button>
            {p.status === "active" ? (
              <Button variant="ghost" size="sm" disabled={pending} onClick={() => act(() => setProjectStatusAction(p.id, "paused"), "Projeto pausado.")}>
                Pausar
              </Button>
            ) : null}
            {p.status === "paused" || p.status === "canceled" ? (
              <Button variant="ghost" size="sm" disabled={pending} onClick={() => act(() => setProjectStatusAction(p.id, "active"), "Projeto retomado.")}>
                Retomar
              </Button>
            ) : null}
            {p.status !== "canceled" && p.status !== "done" ? (
              <Button variant="ghost" size="sm" className="text-danger hover:text-danger" onClick={() => setModal({ kind: "cancel" })}>
                Cancelar projeto
              </Button>
            ) : null}
          </div>
        </Card>
        {seeMoney ? (
          <Card className="lg:w-80">
            <dl className="flex flex-col gap-2 text-[15px]">
              <Row label="Valor do projeto" value={formatBRL(p.priceCents)} strong />
              {p.contract ? (
                <>
                  <Row label="Mensalidade do pacote" value={formatBRL(p.contract.baseCents)} />
                  {p.priceCents > p.contract.baseCents ? (
                    <Row label="Avulsos no mês" value={formatBRL(p.priceCents - p.contract.baseCents)} />
                  ) : null}
                  {p.contract.billingDueDate ? <Row label="Vencimento" value={formatDate(p.contract.billingDueDate)} /> : null}
                </>
              ) : null}
              <Row label="Recebido" value={formatBRL(p.receivedCents)} />
              <Row label="A receber" value={formatBRL(Math.max(0, p.priceCents - p.receivedCents))} />
              <Row label="Custo com profissionais" value={formatBRL(cost)} />
              <Row
                label="Margem"
                value={
                  <span className={p.priceCents - cost < 0 ? "text-danger" : undefined}>
                    {formatBRL(p.priceCents - cost)}
                    {p.priceCents ? ` (${Math.round(((p.priceCents - cost) / p.priceCents) * 100)}%)` : ""}
                  </span>
                }
              />
            </dl>
          </Card>
        ) : null}
      </div>

      {deliverables.length === 0 ? (
        <Card>
          <p className="text-center text-text-2">Nenhuma entrega. Adicione um serviço ou adicional.</p>
        </Card>
      ) : (
        <div className="flex flex-col gap-4">
          {deliverables.map((d) => {
            const stepsDone = d.steps.filter((s) => s.status === "done").length;
            const current = d.steps.find((s) => s.status !== "done");
            return (
              <Card key={d.id} flush>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3.5">
                  <div className="min-w-0">
                    <h2 className="font-semibold">{d.title}</h2>
                    <p className="text-sm text-text-2">
                      {d.steps.length ? `${stepsDone} de ${d.steps.length} etapas` : "Sem etapas"}
                      {current ? ` · agora: ${current.name}` : d.steps.length ? " · entregue" : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <DueBadge due={d.dueDate} state={d.state} />
                    {seeMoney ? (
                      <span className="tabular text-sm font-medium">{p.contract && d.priceCents === 0 ? "No pacote" : formatBRL(d.priceCents)}</span>
                    ) : null}
                    {editable ? (
                      <Button variant="ghost" size="sm" aria-label={`Editar ${d.title}`} onClick={() => setModal({ kind: "deliverable", deliverable: d })}>
                        <Pencil aria-hidden className="size-4" />
                      </Button>
                    ) : null}
                  </div>
                </div>
                {d.steps.length ? (
                  <ol className="divide-y divide-border">
                    {d.steps.map((s, i) => (
                      <li
                        key={s.id}
                        className={cn(
                          "grid items-center gap-x-3 gap-y-2 px-5 py-3 sm:grid-cols-[132px_1fr_auto]",
                          s.status === "done" && "bg-surface-2/50",
                        )}
                      >
                        <select
                          aria-label={`Situação de ${s.name}`}
                          value={s.status}
                          disabled={pending || !editable}
                          onChange={(e) => act(() => setStepStatusAction(s.id, e.target.value as StepStatus))}
                          className={cn(
                            "h-9 rounded-md border px-2 text-sm font-medium",
                            s.status === "done"
                              ? "border-success/30 bg-success-soft text-success"
                              : s.status === "doing"
                                ? "border-accent/30 bg-accent-soft text-accent"
                                : "border-border-strong bg-surface text-text",
                          )}
                        >
                          {(Object.keys(STEP_STATUS_LABEL) as StepStatus[]).map((k) => (
                            <option key={k} value={k}>
                              {STEP_STATUS_LABEL[k]}
                            </option>
                          ))}
                        </select>
                        <div className="min-w-0">
                          <p className={cn("font-medium", s.status === "done" && "text-text-2 line-through decoration-text-3")}>{s.name}</p>
                          <p className="text-sm text-text-2">
                            {s.professionalName ?? "Sem responsável"}
                            {seeMoney && s.payCents ? ` · ${formatBRL(s.payCents)}` : ""}
                            {s.paid ? " · repassado" : ""}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1 sm:justify-end">
                          <DueBadge due={s.dueDate} state={s.state} compact />
                          {editable ? (
                            <>
                              <Button variant="ghost" size="sm" aria-label="Subir etapa" disabled={pending || i === 0} onClick={() => act(() => moveStepAction(s.id, "up"))}>
                                <ArrowUp aria-hidden className="size-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-label="Descer etapa"
                                disabled={pending || i === d.steps.length - 1}
                                onClick={() => act(() => moveStepAction(s.id, "down"))}
                              >
                                <ArrowDown aria-hidden className="size-4" />
                              </Button>
                              <Button variant="ghost" size="sm" aria-label={`Editar ${s.name}`} onClick={() => setModal({ kind: "step", deliverable: d, step: s })}>
                                <Pencil aria-hidden className="size-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-label={`Inserir etapa depois de ${s.name}`}
                                onClick={() => setModal({ kind: "step", deliverable: d, after: s.id })}
                              >
                                <Plus aria-hidden className="size-4" />
                              </Button>
                            </>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : null}
                {editable ? (
                  <div className="border-t border-border px-5 py-2.5">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setModal({ kind: "step", deliverable: d, after: d.steps.at(-1)?.id ?? null })}
                    >
                      <Plus aria-hidden className="size-4" />
                      Adicionar etapa
                    </Button>
                  </div>
                ) : null}
              </Card>
            );
          })}
        </div>
      )}

      {modal?.kind === "step" ? (
        <StepDialog
          key={modal.step?.id ?? `new-${modal.after}`}
          deliverable={modal.deliverable}
          step={modal.step}
          after={modal.after ?? null}
          today={today}
          professionals={professionals}
          seeMoney={seeMoney}
          onClose={() => setModal(null)}
          onDone={(msg) => {
            setModal(null);
            setNotice(msg);
          }}
        />
      ) : null}
      {modal?.kind === "deliverable" ? (
        <DeliverableDialog
          deliverable={modal.deliverable}
          seeMoney={seeMoney}
          onClose={() => setModal(null)}
          onDone={(msg) => {
            setModal(null);
            setNotice(msg);
          }}
        />
      ) : null}
      {modal?.kind === "project" ? (
        <ProjectDialog project={p} onClose={() => setModal(null)} onDone={(msg) => { setModal(null); setNotice(msg); }} />
      ) : null}
      {modal?.kind === "items" ? (
        <ItemsDialog
          projectId={p.id}
          services={services}
          defaultDue={p.dueDate < today ? today : p.dueDate}
          today={today}
          seeMoney={seeMoney}
          onClose={() => setModal(null)}
          onDone={(msg) => {
            setModal(null);
            setNotice(msg);
          }}
        />
      ) : null}
      {modal?.kind === "receive" ? (
        <ReceiveDialog
          projectId={p.id}
          suggested={Math.max(0, p.priceCents - p.receivedCents)}
          onClose={() => setModal(null)}
          onDone={(msg) => {
            setModal(null);
            setNotice(msg);
          }}
        />
      ) : null}
      {modal?.kind === "cancel" ? (
        <Dialog open onClose={() => setModal(null)} title="Cancelar projeto">
          <div className="flex flex-col gap-4">
            <p>As entregas saem da fila de prazos. Dá para retomar depois.</p>
            {error ? <Alert tone="danger">{error}</Alert> : null}
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setModal(null)}>
                Voltar
              </Button>
              <Button
                variant="destructive"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const r = await setProjectStatusAction(p.id, "canceled");
                    if (!r.ok) return setError(r.error);
                    setModal(null);
                    setNotice("Projeto cancelado.");
                  })
                }
              >
                Cancelar projeto
              </Button>
            </div>
          </div>
        </Dialog>
      ) : null}
    </>
  );
}

function Row({ label, value, strong }: { label: string; value: React.ReactNode; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-text-2">{label}</dt>
      <dd className={cn("tabular whitespace-nowrap text-right", strong ? "text-lg font-semibold" : "font-medium")}>{value}</dd>
    </div>
  );
}

function useSubmit(onDone: (msg: string) => void) {
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  function submit(fn: () => Promise<Result<unknown>>, msg: string) {
    setError(undefined);
    start(async () => {
      const r = await fn();
      if (!r.ok) return setError(r.error);
      onDone(msg);
    });
  }
  return { error, pending, submit };
}

function StepDialog({
  deliverable,
  step,
  after,
  today,
  professionals,
  seeMoney,
  onClose,
  onDone,
}: {
  deliverable: DeliverableView;
  step?: Step;
  after: string | null;
  today: string;
  professionals: Opt[];
  seeMoney: boolean;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const { error, pending, submit } = useSubmit(onDone);
  const [position, setPosition] = useState(after ?? "");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const afterStep = deliverable.steps.find((s) => s.id === position);
  const nextStep = afterStep ? deliverable.steps[deliverable.steps.indexOf(afterStep) + 1] : deliverable.steps[0];
  const suggestedDue = step?.dueDate ?? nextStep?.dueDate ?? afterStep?.dueDate ?? deliverable.dueDate ?? today;

  return (
    <Dialog open onClose={onClose} title={step ? `Etapa: ${step.name}` : `Nova etapa em ${deliverable.title}`}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const input = {
            name: String(f.get("name") ?? ""),
            professionalId: String(f.get("professionalId") ?? "") || null,
            pay: String(f.get("pay") ?? ""),
            dueDate: String(f.get("dueDate") ?? ""),
          };
          if (step) submit(() => updateStepAction(step.id, input), `Etapa ${input.name} atualizada.`);
          else submit(() => addStepAction(deliverable.id, position || null, input), `Etapa ${input.name} incluída.`);
        }}
      >
        <TextField label="Nome da etapa" name="name" required maxLength={60} defaultValue={step?.name} placeholder="Ex.: Entrega do terceirizado" />
        {!step ? (
          <SelectField
            label="Posição"
            value={position}
            onChange={(e) => setPosition(e.target.value)}
            options={[
              { value: "", label: "No início" },
              ...deliverable.steps.map((s) => ({ value: s.id, label: `Depois de ${s.name}` })),
            ]}
          />
        ) : null}
        <SelectField
          label="Responsável"
          name="professionalId"
          defaultValue={step?.professionalId ?? ""}
          disabled={step?.paid}
          options={[{ value: "", label: "Sem responsável" }, ...professionals.map((p) => ({ value: p.id, label: p.name }))]}
          hint={professionals.length ? undefined : "Cadastre profissionais e terceirizados em Ajustes."}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          {seeMoney ? (
            <TextField
              label="Valor pago ao profissional (R$)"
              name="pay"
              inputMode="decimal"
              placeholder="0,00"
              defaultValue={step?.payCents ? centsToInput(step.payCents) : ""}
              disabled={step?.paid}
              hint={step?.paid ? "Já repassado." : "Entra em Repasses quando a etapa for concluída."}
            />
          ) : (
            <input type="hidden" name="pay" value={step?.payCents ? centsToInput(step.payCents) : ""} />
          )}
          <TextField label="Prazo" name="dueDate" type="date" required defaultValue={suggestedDue} />
        </div>
        {step?.paid ? (
          <>
            <input type="hidden" name="professionalId" value={step.professionalId ?? ""} />
            <input type="hidden" name="pay" value={centsToInput(step.payCents)} />
          </>
        ) : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {confirmRemove && step ? (
          <div className="flex flex-col gap-3 rounded-md border border-danger/30 bg-danger-soft p-3">
            <p className="text-sm text-danger">Remover a etapa {step.name}?</p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setConfirmRemove(false)}>
                Voltar
              </Button>
              <Button variant="destructive" size="sm" disabled={pending} onClick={() => submit(() => removeStepAction(step.id), `Etapa ${step.name} removida.`)}>
                Remover
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap justify-between gap-3">
            {step && !step.paid ? (
              <Button variant="ghost" className="text-danger hover:text-danger" onClick={() => setConfirmRemove(true)}>
                <Trash2 aria-hidden className="size-4" />
                Remover
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-3">
              <Button variant="secondary" onClick={onClose}>
                Cancelar
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? "Salvando…" : step ? "Salvar" : "Incluir etapa"}
              </Button>
            </div>
          </div>
        )}
      </form>
    </Dialog>
  );
}

function DeliverableDialog({
  deliverable: d,
  seeMoney,
  onClose,
  onDone,
}: {
  deliverable: DeliverableView;
  seeMoney: boolean;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const { error, pending, submit } = useSubmit(onDone);
  const [confirm, setConfirm] = useState(false);
  return (
    <Dialog open onClose={onClose} title={`Entrega: ${d.title}`}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          submit(
            () =>
              updateDeliverableAction(d.id, {
                title: String(f.get("title") ?? ""),
                price: String(f.get("price") ?? ""),
                dueDate: String(f.get("dueDate") ?? ""),
              }),
            "Entrega atualizada.",
          );
        }}
      >
        <TextField label="Nome" name="title" required maxLength={80} defaultValue={d.title} />
        <div className="grid gap-4 sm:grid-cols-2">
          {seeMoney ? (
            <TextField label="Valor cobrado (R$)" name="price" inputMode="decimal" defaultValue={centsToInput(d.priceCents)} />
          ) : (
            <input type="hidden" name="price" value={centsToInput(d.priceCents)} />
          )}
          <TextField label="Prazo de entrega" name="dueDate" type="date" required defaultValue={d.dueDate} />
        </div>
        <p className="text-sm text-text-2">Mudar o prazo da entrega não move as etapas: ajuste cada uma se precisar.</p>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {confirm ? (
          <div className="flex flex-col gap-3 rounded-md border border-danger/30 bg-danger-soft p-3">
            <p className="text-sm text-danger">Retirar {d.title} do projeto? O valor sai do total do projeto.</p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setConfirm(false)}>
                Voltar
              </Button>
              <Button variant="destructive" size="sm" disabled={pending} onClick={() => submit(() => cancelDeliverableAction(d.id), `${d.title} retirada do projeto.`)}>
                Retirar
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap justify-between gap-3">
            <Button variant="ghost" className="text-danger hover:text-danger" onClick={() => setConfirm(true)}>
              <Trash2 aria-hidden className="size-4" />
              Retirar do projeto
            </Button>
            <div className="flex gap-3">
              <Button variant="secondary" onClick={onClose}>
                Cancelar
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? "Salvando…" : "Salvar"}
              </Button>
            </div>
          </div>
        )}
      </form>
    </Dialog>
  );
}

function ProjectDialog({ project: p, onClose, onDone }: { project: ProjectView; onClose: () => void; onDone: (msg: string) => void }) {
  const { error, pending, submit } = useSubmit(onDone);
  return (
    <Dialog open onClose={onClose} title="Editar projeto">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          submit(
            () =>
              updateProjectAction(p.id, {
                title: String(f.get("title") ?? ""),
                startDate: String(f.get("startDate") ?? ""),
                dueDate: String(f.get("dueDate") ?? ""),
                notes: String(f.get("notes") ?? ""),
              }),
            "Projeto atualizado.",
          );
        }}
      >
        <TextField label="Nome do projeto" name="title" required maxLength={80} defaultValue={p.title} />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Início" name="startDate" type="date" required defaultValue={p.startDate} />
          <TextField label="Prazo final" name="dueDate" type="date" required defaultValue={p.dueDate} />
        </div>
        <TextAreaField label="Observações" name="notes" maxLength={1000} defaultValue={p.notes ?? ""} />
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? "Salvando…" : "Salvar"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function ItemsDialog({
  projectId,
  services,
  defaultDue,
  today,
  seeMoney,
  onClose,
  onDone,
}: {
  projectId: string;
  services: Array<Opt & { steps: number }>;
  defaultDue: string;
  today: string;
  seeMoney: boolean;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const { error, pending, submit } = useSubmit(onDone);
  const [kind, setKind] = useState<"service" | "extra">(services.length ? "service" : "extra");
  return (
    <Dialog open onClose={onClose} title="Adicionar ao projeto">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const item =
            kind === "service"
              ? {
                  kind: "service" as const,
                  serviceId: String(f.get("serviceId") ?? ""),
                  quantity: Number(f.get("quantity") ?? 1),
                  price: String(f.get("price") ?? ""),
                }
              : { kind: "extra" as const, title: String(f.get("title") ?? ""), price: String(f.get("price") ?? "") };
          submit(() => addProjectItemsAction(projectId, { items: [item], dueDate: String(f.get("dueDate") ?? "") }), "Adicionado ao projeto.");
        }}
      >
        <div role="radiogroup" aria-label="Tipo" className="grid grid-cols-2 gap-2">
          {(
            [
              ["service", "Serviço com etapas"],
              ["extra", "Adicional livre"],
            ] as const
          ).map(([k, label]) => (
            <label
              key={k}
              className={cn(
                "flex h-11 cursor-pointer items-center justify-center rounded-md border text-[15px] font-medium",
                kind === k ? "border-accent bg-accent-soft text-accent" : "border-border-strong text-text-2",
              )}
            >
              <input type="radio" name="kind" className="sr-only" checked={kind === k} onChange={() => setKind(k)} />
              {label}
            </label>
          ))}
        </div>
        {kind === "service" ? (
          <div className="grid gap-4 sm:grid-cols-[1fr_100px]">
            <SelectField
              label="Serviço"
              name="serviceId"
              required
              options={services.map((s) => ({ value: s.id, label: s.steps ? `${s.name} (${s.steps} etapas)` : s.name }))}
            />
            <TextField label="Quantidade" name="quantity" type="number" min={1} max={30} defaultValue={1} required />
          </div>
        ) : (
          <TextField label="Descrição" name="title" required maxLength={80} placeholder="Ex.: Vídeo extra (terceirizado)" />
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          {seeMoney ? (
            <TextField
              label={kind === "service" ? "Preço por unidade (R$)" : "Valor (R$)"}
              name="price"
              inputMode="decimal"
              placeholder={kind === "service" ? "Preço do serviço" : "0,00"}
            />
          ) : null}
          <TextField label="Prazo" name="dueDate" type="date" required min={today} defaultValue={defaultDue} />
        </div>
        {kind === "extra" ? (
          <p className="text-sm text-text-2">O adicional entra sem etapas. Depois de criado, use Adicionar etapa para montar o processo.</p>
        ) : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? "Adicionando…" : "Adicionar"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function ReceiveDialog({
  projectId,
  suggested,
  onClose,
  onDone,
}: {
  projectId: string;
  suggested: number;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const { error, pending, submit } = useSubmit(onDone);
  const [amount, setAmount] = useState(suggested ? centsToInput(suggested) : "");
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  return (
    <Dialog open onClose={onClose} title="Registrar recebimento">
      <div className="flex flex-col gap-4">
        <TextField label="Valor recebido (R$)" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <PaymentPicker value={method} onChange={setMethod} name="receive-method" />
        <p className="text-sm text-text-2">Entra como venda do cliente: aparece no faturamento, no Painel e em Finanças.</p>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            disabled={pending}
            onClick={() => {
              if (!method) return;
              submit(() => receiveProjectPaymentAction(projectId, { amount, paymentMethod: method }), `Recebimento de ${formatBRL(parseBRL(amount) ?? 0)} registrado.`);
            }}
          >
            {pending ? "Registrando…" : "Registrar"}
          </Button>
        </div>
        {!method ? <p className="text-right text-sm text-text-3">Escolha a forma de pagamento.</p> : null}
      </div>
    </Dialog>
  );
}
