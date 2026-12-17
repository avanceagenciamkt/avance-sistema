import type { Permission } from "@/server/auth/permissions";

export type NavIcon =
  | "inicio"
  | "balcao"
  | "agenda"
  | "pedidos"
  | "clientes"
  | "caixa"
  | "painel"
  | "financas"
  | "ajustes"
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

export function navItems(flow: "agenda" | "pedidos"): NavItem[] {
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
