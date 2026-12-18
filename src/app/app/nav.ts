import type { Flow } from "@/lib/segments";
import type { Permission } from "@/server/auth/permissions";

export type NavIcon =
  | "inicio"
  | "balcao"
  | "agenda"
  | "pedidos"
  | "projetos"
  | "prazos"
  | "crm"
  | "contratos"
  | "clientes"
  | "caixa"
  | "painel"
  | "financas"
  | "ajustes"
  | "lojas"
  | "mais";

export type NavItem = {
  href: string;
  label: string;
  icon: NavIcon;
  permission?: Permission;
  /** Bloco do menu lateral: o dia a dia da loja ou a gestão do negócio. */
  group: "operacao" | "gestao";
  /** Aparece na barra inferior do celular. Os demais ficam em "Mais". */
  primary?: boolean;
};

export const NAV_GROUPS: Record<NavItem["group"], string> = {
  operacao: "Operação",
  gestao: "Gestão",
};

/** Só para quem administra o sistema, dentro da loja da AVANCE. */
export const STORES_ITEM: NavItem = { href: "/app/lojas", label: "Lojas", icon: "lojas", group: "gestao" };

export function navItems(flow: Flow): NavItem[] {
  if (flow === "projetos") {
    // Agência: o dia a dia é projeto, prazo e relacionamento; sem balcão nem caixa de gaveta.
    return [
      { href: "/app", label: "Início", icon: "inicio", group: "operacao", primary: true },
      { href: "/app/projetos", label: "Projetos", icon: "projetos", permission: "projects.edit", group: "operacao", primary: true },
      { href: "/app/prazos", label: "Prazos", icon: "prazos", permission: "projects.edit", group: "operacao", primary: true },
      { href: "/app/crm", label: "CRM", icon: "crm", permission: "crm.edit", group: "operacao", primary: true },
      { href: "/app/clientes", label: "Clientes", icon: "clientes", permission: "customers.view", group: "operacao" },
      { href: "/app/contratos", label: "Contratos", icon: "contratos", permission: "reports.view", group: "gestao" },
      { href: "/app/painel", label: "Painel", icon: "painel", permission: "reports.view", group: "gestao" },
      { href: "/app/financas", label: "Finanças", icon: "financas", permission: "finance.view", group: "gestao" },
      { href: "/app/ajustes", label: "Ajustes", icon: "ajustes", permission: "settings.edit", group: "gestao" },
    ];
  }
  return [
    { href: "/app", label: "Início", icon: "inicio", group: "operacao", primary: true },
    { href: "/app/balcao", label: "Balcão", icon: "balcao", permission: "sales.create", group: "operacao", primary: true },
    flow === "agenda"
      ? { href: "/app/agenda", label: "Agenda", icon: "agenda", group: "operacao", primary: true }
      : { href: "/app/pedidos", label: "Pedidos", icon: "pedidos", group: "operacao", primary: true },
    { href: "/app/clientes", label: "Clientes", icon: "clientes", permission: "customers.view", group: "operacao", primary: true },
    { href: "/app/caixa", label: "Caixa", icon: "caixa", permission: "cash.operate", group: "operacao" },
    { href: "/app/painel", label: "Painel", icon: "painel", permission: "reports.view", group: "gestao" },
    { href: "/app/financas", label: "Finanças", icon: "financas", permission: "finance.view", group: "gestao" },
    { href: "/app/ajustes", label: "Ajustes", icon: "ajustes", permission: "settings.edit", group: "gestao" },
  ];
}
