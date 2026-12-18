import { ChevronRight, LogOut } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { signOutAction } from "@/app/actions/auth";
import { SEGMENT_INFO } from "@/lib/segments";
import { can, roleLabel } from "@/server/auth/permissions";
import { getPlatformAdmin } from "@/server/auth/platform";
import { listUserStores, requireStore } from "@/server/auth/session";
import { canCreateSegment } from "@/server/stores";
import { Card, PageHeader } from "@/ui/surface";
import { navItems, STORES_ITEM } from "../nav";
import { StoreSwitcher } from "../store-switcher";

export const metadata: Metadata = { title: "Mais" };

export default async function MorePage() {
  const { user, store, role } = await requireStore();
  const items = navItems(SEGMENT_INFO[store.segment].flow).filter(
    (i) => !i.primary && (!i.permission || can(role, i.permission)),
  );
  const platform = store.segment === "agencia" ? await getPlatformAdmin() : null;
  if (platform?.storeId === store.id) items.push(STORES_ITEM);
  const myStores = await listUserStores(user.id);
  const canCreate = canCreateSegment(user.email, "agencia");

  return (
    <>
      <PageHeader title="Mais" />
      {myStores.length > 1 || canCreate ? (
        <Card flush className="mb-4">
          <StoreSwitcher current={store.id} stores={myStores} canCreate={canCreate} />
        </Card>
      ) : null}
      {items.length ? (
        <Card flush className="mb-4">
          <ul className="divide-y divide-border">
            {items.map((it) => (
              <li key={it.href}>
                <Link href={it.href} className="flex h-14 items-center justify-between px-5 hover:bg-surface-2">
                  <span className="font-medium">{it.label}</span>
                  <ChevronRight aria-hidden className="size-5 text-text-3" />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      <Card>
        <p className="font-medium">{user.name}</p>
        <p className="text-sm text-text-2">
          {user.email} · {roleLabel(role, SEGMENT_INFO[store.segment].flow === "projetos")} em {store.name}
        </p>
        <Link
          href="/app/conta"
          className="mt-4 flex min-h-11 items-center justify-between gap-2 rounded-md py-2 text-[15px] border border-border-strong px-4 font-medium hover:bg-surface-2"
        >
          <span>
            Minha conta <span className="font-normal text-text-2">· nome, e-mail, senha</span>
          </span>
          <ChevronRight aria-hidden className="size-5 text-text-3" />
        </Link>
        <form action={signOutAction} className="mt-3">
          <button
            type="submit"
            className="inline-flex h-11 items-center gap-2 rounded-md border border-border-strong px-4 font-medium hover:bg-surface-2"
          >
            <LogOut aria-hidden className="size-[18px]" strokeWidth={1.75} />
            Sair
          </button>
        </form>
      </Card>
    </>
  );
}
