import { LogOut } from "lucide-react";
import type { CSSProperties } from "react";
import { signOutAction } from "@/app/actions/auth";
import { accentVars } from "@/lib/color";
import { SEGMENT_INFO } from "@/lib/segments";
import { can, ROLE_LABEL } from "@/server/auth/permissions";
import { requireStore } from "@/server/auth/session";
import { AvanceSignature } from "@/ui/brand";
import { navItems } from "./nav";
import { BottomNav, SideNav } from "./nav-links";

export default async function AppLayout({ children }: LayoutProps<"/app">) {
  const { user, store, role } = await requireStore();
  const items = navItems(SEGMENT_INFO[store.segment].flow).filter(
    (i) => !i.permission || can(role, i.permission),
  );

  return (
    <div className="min-h-dvh" style={accentVars(store.accentColor) as CSSProperties}>
      {/* Menu lateral: a partir de 1024 px */}
      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col border-r border-border bg-surface lg:flex">
        <div className="border-b border-border px-5 py-4">
          <p className="truncate font-semibold text-text">{store.name}</p>
          <p className="text-sm text-text-2">{SEGMENT_INFO[store.segment].label}</p>
        </div>
        <nav aria-label="Principal" className="flex-1 overflow-y-auto p-3">
          <SideNav items={items} />
        </nav>
        <div className="border-t border-border p-3">
          <div className="px-3 pb-2">
            <p className="truncate text-sm font-medium text-text">{user.name}</p>
            <p className="text-sm text-text-2">{ROLE_LABEL[role]}</p>
          </div>
          <form action={signOutAction}>
            <button
              type="submit"
              className="flex h-10 w-full items-center gap-3 rounded-md px-3 text-[15px] text-text-2 hover:bg-surface-2 hover:text-text"
            >
              <LogOut aria-hidden className="size-[18px]" strokeWidth={1.75} />
              Sair
            </button>
          </form>
        </div>
      </aside>

      {/* Topo no celular */}
      <header className="sticky top-0 z-20 flex h-14 items-center border-b border-border bg-surface/95 px-4 backdrop-blur lg:hidden">
        <p className="truncate font-semibold">{store.name}</p>
      </header>

      <main className="px-4 pb-28 pt-6 sm:px-6 lg:ml-60 lg:px-10 lg:pb-12 lg:pt-10">
        <div className="mx-auto w-full max-w-5xl">{children}</div>
        <footer className="mx-auto mt-12 flex w-full max-w-5xl justify-center border-t border-border pt-6">
          <AvanceSignature />
        </footer>
      </main>

      {/* Barra inferior no celular */}
      <nav
        aria-label="Principal"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <BottomNav items={items} />
      </nav>
    </div>
  );
}
