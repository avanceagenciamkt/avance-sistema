import type { Role } from "@/server/db/schema";

/**
 * O que cada papel pode fazer. Fonte única: telas e ações do servidor consultam daqui.
 * O dono poderá ajustar permissões por loja numa etapa futura (Escopo da Fase 2, seção 7).
 */
export const PERMISSIONS = {
  "sales.create": ["owner", "manager", "staff"],
  "sales.refund": ["owner", "manager"],
  "customers.view": ["owner", "manager", "staff"],
  "customers.edit": ["owner", "manager", "staff"],
  "customers.delete": ["owner", "manager"],
  "customers.viewPhone": ["owner", "manager"],
  "rewards.redeem": ["owner", "manager"],
  "cash.operate": ["owner", "manager", "staff"],
  "agenda.edit": ["owner", "manager", "staff"],
  "orders.edit": ["owner", "manager", "staff"],
  "projects.edit": ["owner", "manager", "staff"],
  "crm.edit": ["owner", "manager", "staff"],
  "contracts.edit": ["owner", "manager"],
  "reports.view": ["owner", "manager"],
  "finance.view": ["owner"],
  "finance.edit": ["owner"],
  "settings.edit": ["owner"],
  "team.manage": ["owner"],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly Role[]).includes(role);
}

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Dono",
  manager: "Gerente",
  staff: "Atendente",
};

/** Na agência os papéis têm nomes do dia a dia de uma agência. */
const AGENCY_ROLE_LABEL: Record<Role, string> = {
  owner: "Sócio",
  manager: "Gerente",
  staff: "Equipe",
};

export function roleLabel(role: Role, agency: boolean): string {
  return (agency ? AGENCY_ROLE_LABEL : ROLE_LABEL)[role];
}

/** O que cada papel enxerga, para explicar na hora de convidar. */
export function roleDescription(role: Role, agency: boolean): string {
  if (agency) {
    return {
      owner: "Tudo, inclusive Finanças, Ajustes e equipe.",
      manager: "Produção, CRM, contratos, cobranças e valores. Sem Finanças e Ajustes.",
      staff: "Projetos, Prazos, CRM e Clientes, sem valores nem telefones.",
    }[role];
  }
  return {
    owner: "Tudo, inclusive Finanças, Ajustes e equipe.",
    manager: "Atendimento, caixa, clientes e Painel. Sem Finanças e Ajustes.",
    staff: "Balcão, agenda ou pedidos, caixa e clientes, sem telefones nem relatórios.",
  }[role];
}
