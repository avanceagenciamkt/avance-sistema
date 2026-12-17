import type { ExpenseCategory } from "@/server/db/schema";

export const EXPENSE_LABEL: Record<ExpenseCategory, string> = {
  aluguel: "Aluguel",
  contas: "Água, luz e internet",
  produtos: "Produtos e insumos",
  equipe: "Equipe",
  comissao: "Comissões",
  impostos: "Impostos e taxas",
  marketing: "Marketing",
  manutencao: "Manutenção",
  outros: "Outros",
};

/** Opções do formulário (comissão é lançada pelo cálculo, não à mão). */
export const EXPENSE_OPTIONS = (Object.keys(EXPENSE_LABEL) as ExpenseCategory[])
  .filter((c) => c !== "comissao")
  .map((value) => ({ value, label: EXPENSE_LABEL[value] }));
