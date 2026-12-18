"use client";

import {
  BarChart3,
  CalendarClock,
  CalendarDays,
  Ellipsis,
  FolderKanban,
  Handshake,
  Repeat,
  House,
  Landmark,
  Receipt,
  Settings2,
  ShoppingBag,
  Store,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";
import { NAV_GROUPS, type NavIcon, type NavItem } from "./nav";

const ICONS: Record<NavIcon, LucideIcon> = {
  inicio: House,
  balcao: Receipt,
  agenda: CalendarDays,
  pedidos: ShoppingBag,
  projetos: FolderKanban,
  prazos: CalendarClock,
  crm: Handshake,
  contratos: Repeat,
  clientes: Users,
  caixa: Wallet,
  painel: BarChart3,
  financas: Landmark,
  ajustes: Settings2,
  lojas: Store,
  mais: Ellipsis,
};

function isActive(pathname: string, href: string) {
  return href === "/app" ? pathname === "/app" : pathname === href || pathname.startsWith(href + "/");
}

/** Menu lateral (computador e tablet), em blocos: Operação e Gestão. */
export function SideNav({ items }: { items: NavItem[] }) {
  const groups = (Object.keys(NAV_GROUPS) as NavItem["group"][])
    .map((g) => ({ key: g, label: NAV_GROUPS[g], items: items.filter((i) => i.group === g) }))
    .filter((g) => g.items.length);
  return (
    <div className="flex flex-col gap-5">
      {groups.map((g) => (
        <div key={g.key}>
          <p className="mb-1 px-3 text-xs font-medium uppercase tracking-wide text-text-3">{g.label}</p>
          <SideNavList items={g.items} />
        </div>
      ))}
    </div>
  );
}

function SideNavList({ items }: { items: NavItem[] }) {
  const pathname = usePathname();
  return (
    <ul className="flex flex-col gap-0.5">
      {items.map((it) => {
        const Icon = ICONS[it.icon];
        const active = isActive(pathname, it.href);
        return (
          <li key={it.href}>
            <Link
              href={it.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-10 items-center gap-3 rounded-md px-3 text-[15px] transition-colors duration-100",
                active ? "bg-surface-2 font-medium text-text" : "text-text-2 hover:bg-surface-2 hover:text-text",
              )}
            >
              <Icon aria-hidden className={cn("size-[18px]", active && "text-accent")} strokeWidth={1.75} />
              {it.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Barra inferior (celular): até 4 itens principais + "Mais". */
export function BottomNav({ items }: { items: NavItem[] }) {
  const pathname = usePathname();
  const primary = items.filter((i) => i.primary).slice(0, 4);
  const all: NavItem[] = [...primary, { href: "/app/mais", label: "Mais", icon: "mais", group: "operacao" }];
  const moreActive = !primary.some((i) => isActive(pathname, i.href));
  return (
    <ul className="grid" style={{ gridTemplateColumns: `repeat(${all.length}, minmax(0, 1fr))` }}>
      {all.map((it) => {
        const Icon = ICONS[it.icon];
        const active = it.icon === "mais" ? moreActive : isActive(pathname, it.href);
        return (
          <li key={it.href}>
            <Link
              href={it.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-16 flex-col items-center justify-center gap-1 text-xs font-medium",
                active ? "text-accent" : "text-text-2",
              )}
            >
              <Icon aria-hidden className="size-[22px]" strokeWidth={active ? 2 : 1.75} />
              {it.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
