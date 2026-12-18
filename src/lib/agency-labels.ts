import type { LeadSource, LeadStage, StepStatus } from "@/server/db/schema";

/** Funil do CRM, na ordem da relação com a agência. */
export const LEAD_STAGE_INFO: Record<LeadStage, { label: string; hint: string; open: boolean }> = {
  novo: { label: "Novo", hint: "Chegou, ninguém falou ainda", open: true },
  contato: { label: "Em contato", hint: "Primeira conversa feita", open: true },
  qualificado: { label: "Qualificado", hint: "Tem perfil e interesse real", open: true },
  proposta: { label: "Proposta enviada", hint: "Aguardando resposta", open: true },
  negociacao: { label: "Negociação", hint: "Ajustando valores e escopo", open: true },
  ganho: { label: "Fechado", hint: "Virou cliente", open: false },
  perdido: { label: "Perdido", hint: "Não seguiu", open: false },
};

export const LEAD_SOURCE_LABEL: Record<LeadSource, string> = {
  instagram: "Instagram",
  whatsapp: "WhatsApp",
  indicacao: "Indicação",
  site: "Site",
  google: "Google",
  evento: "Evento",
  outro: "Outro",
};

export const STEP_STATUS_LABEL: Record<StepStatus, string> = {
  todo: "A fazer",
  doing: "Fazendo",
  done: "Feito",
};

/** Qualificação simples: verba, decisor, necessidade e momento. */
export function leadTemperature(score: number): { label: string; tone: "danger" | "warning" | "info" } {
  if (score >= 3) return { label: "Quente", tone: "danger" };
  if (score === 2) return { label: "Morno", tone: "warning" };
  return { label: "Frio", tone: "info" };
}

export const CONTRACT_STATUS = {
  active: { label: "Ativo", tone: "success" },
  paused: { label: "Pausado", tone: "warning" },
  canceled: { label: "Cancelado", tone: "danger" },
} as const;

export const CHARGE_LABEL = {
  paid: { label: "Pago", tone: "success" },
  late: { label: "Atrasado", tone: "danger" },
  today: { label: "Vence hoje", tone: "warning" },
  open: { label: "A vencer", tone: "info" },
} as const;
