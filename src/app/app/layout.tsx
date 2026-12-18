import { LogOut } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";
import { signOutAction } from "@/app/actions/auth";
import { accentVars } from "@/lib/color";
import { SEGMENT_INFO } from "@/lib/segments";
import { can, roleLabel } from "@/server/auth/permissions";
import { getPlatformAdmin } from "@/server/auth/platform";
import { listUserStores, requireStore } from "@/server/auth/session";
import { pushKeys } from "@/server/push";
import { canCreateSegment } from "@/server/stores";
import { AlertsProvider } from "./alerts";
import { StoreSwitcher } from "./store-switcher";
import { AvanceSignature } from "@/ui/brand";
import { StoreBadge } from "@/ui/store-badge";
import { BillingNotice } from "./billing-notice";
import { navItems, STORES_ITEM } from "./nav";
import { BottomNav, SideNav } from "./nav-links";

/** Só o sistema (e não as páginas dos clientes) pode ser instalado como aplicativo. */
export const metadata: Metadata = {
  manifest: "/app.webmanifest",
  icons: { apple: "/icones/app-180.png" },
  appleWebApp: { capable: true, title: "AVANCE", statusBarStyle: "default" },
};

/**
 * A partir de 768 px (tablet e computador): menu fixo na lateral esquerda.
 * Abaixo disso (celular): barra de atalhos embaixo, com o resto em "Mais".
 */
export default async function AppLayout({ children }: LayoutProps<"/app">) {
  const { user, store, role } = await requireStore();
  const myStores = await listUserStores(user.id);
  const canCreate = canCreateSegment(user.email, "agencia");
  const items = navItems(SEGMENT_INFO[store.segment].flow).filter((i) => !i.permission || can(role, i.permission));
  const platform = store.segment === "agencia" ? await getPlatformAdmin() : null;
  if (platform?.storeId === store.id) items.push(STORES_ITEM);

  return (
    <AlertsProvider publicKey={pushKeys().publicKey}>
      <div className="min-h-dvh" style={accentVars(store.accentColor) as CSSProperties}>
        <aside className="fixed inset-y-0 left-0 z-20 hidden w-60 flex-col border-r border-border bg-surface md:flex">
          <div className="flex items-center gap-3 border-b border-border px-4 py-4">
            <StoreBadge name={store.name} logo={store.logo} />

            <div className="min-w-0">
              <p className="truncate font-semibold leading-tight text-text">{store.name}</p>
              <p className="truncate text-sm text-text-2">{SEGMENT_INFO[store.segment].label}</p>
            </div>
          </div>
          <StoreSwitcher current={store.id} stores={myStores} canCreate={canCreate} />
          <nav aria-label="Principal" className="flex-1 overflow-y-auto px-3 py-4">
            <SideNav items={items} />
          </nav>
          <div className="border-t border-border p-3">
            <Link href="/app/conta" className="block rounded-md px-3 py-1.5 hover:bg-surface-2" title="Minha conta">
              <p className="truncate text-sm font-medium text-text">{user.name}</p>
              <p className="text-sm text-text-2">
                {roleLabel(role, SEGMENT_INFO[store.segment].flow === "projetos")} · Minha conta
              </p>
            </Link>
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
        <header className="sticky top-0 z-20 flex h-14 items-center border-b border-border bg-surface/95 px-4 backdrop-blur md:hidden">
          <div className="flex min-w-0 items-center gap-2.5">
            <StoreBadge name={store.name} logo={store.logo} className="size-8 text-sm" />
            <p className="truncate font-semibold">{store.name}</p>
          </div>
        </header>

        <main className="px-4 pb-28 pt-6 sm:px-6 md:ml-60 md:pb-10 md:pt-8 lg:px-10 lg:pt-10">
          <div className="mx-auto w-full max-w-5xl">
            {role === "owner" ? <BillingNotice storeId={store.id} /> : null}
            {children}
          </div>
          <footer className="mx-auto mt-12 flex w-full max-w-5xl justify-center border-t border-border pt-6">
            <AvanceSignature />
          </footer>
        </main>

        {/* Barra inferior no celular */}
        <nav
          aria-label="Principal"
          className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
        >
          <BottomNav items={items} />
        </nav>
      </div>
    </AlertsProvider>
  );
}
