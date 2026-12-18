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
