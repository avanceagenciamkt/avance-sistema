"use client";

import { Plus } from "lucide-react";
import { useState, useTransition } from "react";
import {
  createExpenseAction,
  deleteExpenseAction,
  launchCommissionAction,
  payExpenseAction,
  unpayExpenseAction,
} from "@/app/actions/financas";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/dates";
import { EXPENSE_OPTIONS } from "@/lib/expenses";
import { formatBRL } from "@/lib/money";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { CheckboxField, SelectField, TextField } from "@/ui/field";
import { Alert, Badge, EmptyState } from "@/ui/surface";

const shortDate = (d: string) => formatDate(d).slice(0, 5);

export function NewExpenseButton({ defaultDue }: { defaultDue: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus aria-hidden className="size-[18px]" />
        Nova despesa
      </Button>
      {open ? <ExpenseDialog defaultDue={defaultDue} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function ExpenseDialog({ defaultDue, onClose }: { defaultDue: string; onClose: () => void }) {
  const [f, setF] = useState({
    description: "",
    category: "",
    amount: "",
    dueDate: defaultDue,
    paid: false,
    repeat: false,
    repeatMonths: "12",
  });
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  function submit() {
    setError(undefined);
    if (!f.category) return setError("Escolha a categoria.");
    start(async () => {
      const r = await createExpenseAction({
        description: f.description,
        category: f.category,
        amount: f.amount,
        dueDate: f.dueDate,
        paid: f.paid,
        repeatMonths: f.repeat ? Number(f.repeatMonths) : 1,
      });
      if (!r.ok) return setError(r.error);
      onClose();
    });
  }

  return (
    <Dialog open onClose={onClose} title="Nova despesa">
      <div className="flex flex-col gap-4">
        <TextField
          label="Descrição"
          maxLength={80}
          autoComplete="off"
          placeholder="Ex.: Aluguel da loja"
          value={f.description}
          onChange={(e) => setF({ ...f, description: e.target.value })}
        />
        <SelectField
          label="Categoria"
          value={f.category}
          onChange={(e) => setF({ ...f, category: e.target.value })}
          options={[{ value: "", label: "Escolha…" }, ...EXPENSE_OPTIONS]}
        />
        <div className="grid grid-cols-2 gap-3">
          <TextField
            label="Valor (R$)"
            inputMode="decimal"
            placeholder="0,00"
            autoComplete="off"
            value={f.amount}
            onChange={(e) => setF({ ...f, amount: e.target.value })}
          />
          <TextField label="Vencimento" type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />
        </div>
        <CheckboxField label="Já está paga" checked={f.paid} onChange={(e) => setF({ ...f, paid: e.target.checked })} />
        <div className="flex flex-wrap items-center gap-3">
          <CheckboxField
            label="Repetir todo mês"
            checked={f.repeat}
            onChange={(e) => setF({ ...f, repeat: e.target.checked })}
            hint={f.repeat ? "Cria uma conta por mês, no mesmo dia de vencimento." : undefined}
          />
          {f.repeat ? (
            <SelectField
              label="Por quantos meses"
              value={f.repeatMonths}
              onChange={(e) => setF({ ...f, repeatMonths: e.target.value })}
              options={Array.from({ length: 11 }, (_, i) => ({ value: String(i + 2), label: `${i + 2} meses` }))}
            />
          ) : null}
        </div>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={submit} disabled={pending}>
            {pending ? "Salvando…" : "Lançar despesa"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

type ExpenseView = {
  id: string;
  description: string;
  category: string;
  categoryLabel: string;
  amountCents: number;
  dueDate: string;
  paidOn: string | null;
};

export function ExpenseList({ expenses, today }: { expenses: ExpenseView[]; today: string }) {
  const [error, setError] = useState<string>();
  const [confirmDelete, setConfirmDelete] = useState<ExpenseView | null>(null);
  const [pending, start] = useTransition();

  function act(fn: () => Promise<{ ok: true } | { ok: false; error: string }>) {
    setError(undefined);
    start(async () => {
      const r = await fn();
      if (!r.ok) setError(r.error);
    });
  }

  if (!expenses.length) {
    return <EmptyState title="Nenhuma conta neste mês">Lance aluguel, contas, produtos e o que mais sair do caixa.</EmptyState>;
  }
  return (
    <>
      {error ? (
        <div className="px-5 pb-3">
          <Alert tone="danger">{error}</Alert>
        </div>
      ) : null}
      <ul className="divide-y divide-border border-t border-border">
        {expenses.map((e) => {
          const overdue = !e.paidOn && e.dueDate < today;
          return (
            <li key={e.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
              <span className="tabular w-12 shrink-0 text-sm text-text-2">{shortDate(e.dueDate)}</span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium [overflow-wrap:anywhere]">{e.description}</span>
                <span className="block text-sm text-text-2">{e.categoryLabel}</span>
              </span>
              <span className="tabular font-medium">{formatBRL(e.amountCents)}</span>
              <span className="flex w-full items-center justify-end gap-2 sm:w-auto">
                {e.paidOn ? (
                  <Badge tone="success">Paga {shortDate(e.paidOn)}</Badge>
                ) : overdue ? (
                  <Badge tone="danger">Vencida</Badge>
                ) : (
                  <Badge>Em aberto</Badge>
                )}
                {e.paidOn ? (
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => act(() => unpayExpenseAction(e.id))}>
                    Desfazer
                  </Button>
                ) : (
                  <Button size="sm" variant="secondary" disabled={pending} onClick={() => act(() => payExpenseAction(e.id))}>
                    Pagar hoje
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-danger hover:text-danger"
                  aria-label={`Excluir ${e.description}`}
                  onClick={() => setConfirmDelete(e)}
                >
                  Excluir
                </Button>
              </span>
            </li>
          );
        })}
      </ul>
      {confirmDelete ? (
        <Dialog open onClose={() => setConfirmDelete(null)} title="Excluir despesa">
          <p>
            Excluir “{confirmDelete.description}” de {formatBRL(confirmDelete.amountCents)}? Ela sai das contas do mês. A
            exclusão fica registrada.
          </p>
          <div className="mt-5 flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setConfirmDelete(null)}>
              Voltar
            </Button>
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() => {
                const id = confirmDelete.id;
                setConfirmDelete(null);
                act(() => deleteExpenseAction(id));
              }}
            >
              Excluir
            </Button>
          </div>
        </Dialog>
      ) : null}
    </>
  );
}

type CommissionRow = {
  professionalId: string;
  name: string;
  percent: number;
  salesCount: number;
  salesCents: number;
  commissionCents: number;
  launched: { paid: boolean; amountCents: number } | null;
};

export function CommissionTable({ rows, month }: { rows: CommissionRow[]; month: string }) {
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  if (!rows.length) {
    return <p className="px-5 pb-5 text-sm text-text-2">Cadastre os profissionais em Ajustes para calcular comissões.</p>;
  }
  return (
    <>
      {error ? (
        <div className="px-5 pb-3">
          <Alert tone="danger">{error}</Alert>
        </div>
      ) : null}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-[15px]">
          <thead>
            <tr className="border-y border-border text-left text-sm text-text-2">
              <th className="px-5 py-2 font-medium">Profissional</th>
              <th className="px-3 py-2 text-right font-medium">Vendas</th>
              <th className="px-3 py-2 text-right font-medium">%</th>
              <th className="px-3 py-2 text-right font-medium">Comissão</th>
              <th className="px-5 py-2 text-right font-medium">
                <span className="sr-only">Situação</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((c) => (
              <tr key={c.professionalId}>
                <td className="px-5 py-3 font-medium">{c.name}</td>
                <td className="tabular px-3 py-3 text-right">
                  {formatBRL(c.salesCents)}
                  <span className="block text-xs text-text-3">
                    {c.salesCount} {c.salesCount === 1 ? "venda" : "vendas"}
                  </span>
                </td>
                <td className={cn("tabular px-3 py-3 text-right", !c.percent && "text-text-3")}>{c.percent}%</td>
                <td className="tabular px-3 py-3 text-right font-medium">{formatBRL(c.commissionCents)}</td>
                <td className="px-5 py-3 text-right">
                  {c.launched ? (
                    <Badge tone={c.launched.paid ? "success" : "info"}>
                      {c.launched.paid ? "Paga" : "Lançada"}
                      {c.launched.amountCents !== c.commissionCents ? ` (${formatBRL(c.launched.amountCents)})` : ""}
                    </Badge>
                  ) : c.commissionCents > 0 ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={pending}
                      onClick={() => {
                        setError(undefined);
                        start(async () => {
                          const r = await launchCommissionAction(c.professionalId, month);
                          if (!r.ok) setError(r.error);
                        });
                      }}
                    >
                      Lançar nas contas
                    </Button>
                  ) : (
                    <span className="text-sm text-text-3">{c.percent ? "Sem vendas" : "Sem percentual"}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="px-5 py-3 text-xs text-text-3">
        Lançada, a comissão vira uma conta do mês (vence no último dia). Se as vendas mudarem depois, exclua e lance de novo.
      </p>
    </>
  );
}
