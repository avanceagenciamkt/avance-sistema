import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { signOutAction } from "@/app/actions/auth";
import { StoreSwitcher } from "@/app/app/store-switcher";
import { formatDate, localDay } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { getStoreContext, listUserStores, requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import { getPlatformSettings, storeSubscription } from "@/server/platform";
import { Button } from "@/ui/button";
import { PayBox } from "@/ui/pay-box";
import { Card } from "@/ui/surface";

export const metadata: Metadata = { title: "Acesso suspenso" };

export default async function SuspendedPage() {
  const user = await requireUser();
  const ctx = await getStoreContext();
  if (!ctx || ctx.store.status === "active") redirect("/app");
  const { store, role } = ctx;
  const owner = role === "owner";
  const [myStores, b, settings] = await Promise.all([
    listUserStores(user.id),
    owner ? storeSubscription(db, store.id) : null,
    owner ? getPlatformSettings(db) : null,
  ]);
  const late = b?.plan === "monthly" && b.dueOn && b.dueOn < localDay();

  return (
    <>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Acesso suspenso</h1>
      <p className="mb-6 text-text-2">Os dados da loja {store.name} estão guardados e nada foi apagado.</p>
      {myStores.length > 1 ? (
        <Card flush className="mb-4">
          <StoreSwitcher current={store.id} stores={myStores} canCreate={false} />
        </Card>
      ) : null}
      <Card>
        {owner && settings ? (
          <>
            <p className="mb-4">
              {late && b.dueOn
                ? `A mensalidade de ${formatBRL(b.priceCents)} venceu em ${formatDate(b.dueOn)}. O acesso volta quando a AVANCE confirmar o pagamento.`
                : "Para reativar, fale com a AVANCE."}
            </p>
            <PayBox
              {...settings}
              pixKey={late ? settings.pixKey : null}
              message={late ? `Olá! Segue o comprovante da mensalidade da loja ${store.name}.` : `Olá! Quero reativar o acesso da loja ${store.name}.`}
            />
          </>
        ) : (
          <p>Fale com o dono da loja para reativar.</p>
        )}
        <form action={signOutAction} className="mt-4">
          <Button type="submit" variant="ghost">
            Sair
          </Button>
        </form>
      </Card>
    </>
  );
}
