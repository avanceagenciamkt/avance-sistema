import type { Permission } from "@/server/auth/permissions";

export type NavIcon =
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
  /** Aparece na barra inferior do celular. Os demais ficam em "Mais". */
  primary?: boolean;
};

export function navItems(flow: "agenda" | "pedidos"): NavItem[] {
  return [
    { href: "/app", label: "Balcão", icon: "balcao", primary: true },
    flow === "agenda"
      ? { href: "/app/agenda", label: "Agenda", icon: "agenda", primary: true }
      : { href: "/app/pedidos", label: "Pedidos", icon: "pedidos", primary: true },
    { href: "/app/clientes", label: "Clientes", icon: "clientes", permission: "customers.view", primary: true },
    { href: "/app/caixa", label: "Caixa", icon: "caixa", permission: "cash.operate", primary: true },
    { href: "/app/painel", label: "Painel", icon: "painel", permission: "reports.view" },
    { href: "/app/financas", label: "Finanças", icon: "financas", permission: "finance.view" },
    { href: "/app/ajustes", label: "Ajustes", icon: "ajustes", permission: "settings.edit" },
  ];
}
