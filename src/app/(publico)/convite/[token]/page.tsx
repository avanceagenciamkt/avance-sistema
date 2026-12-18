import type { Metadata } from "next";
import Link from "next/link";
import { SEGMENT_INFO } from "@/lib/segments";
import { roleDescription, roleLabel } from "@/server/auth/permissions";
import { getCurrentUser } from "@/server/auth/session";
import { db } from "@/server/db";
import { stores } from "@/server/db/schema";
import { readLink } from "@/server/members";
import { Card } from "@/ui/surface";
import { eq } from "drizzle-orm";
import { InviteForm } from "./invite-form";

export const metadata: Metadata = { title: "Convite", robots: { index: false } };

export default async function InvitePage({ params }: PageProps<"/convite/[token]">) {
  const { token } = await params;
  const row = await readLink(db, token, "invite");
  if (!row) {
    return (
      <>
        <h1 className="mb-1 text-2xl font-semibold tracking-tight">Convite inválido</h1>
        <Card>
          <p className="text-text-2">
            Este convite já foi usado, foi cancelado ou venceu (vale por 7 dias). Peça um novo a quem convidou você.
          </p>
        </Card>
        <p className="mt-6 text-center text-sm text-text-2">
          Já tem acesso?{" "}
          <Link href="/entrar" className="font-medium text-accent underline-offset-4 hover:underline">
            Entrar
          </Link>
        </p>
      </>
    );
  }
  const [store] = await db.select({ segment: stores.segment }).from(stores).where(eq(stores.id, row.link.storeId));
  const agency = SEGMENT_INFO[store.segment].flow === "projetos";
  const role = row.link.role ?? "staff";
  const user = await getCurrentUser();

  return (
    <>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Você recebeu um convite</h1>
      <p className="mb-6 text-text-2">
        Para acessar <strong className="font-semibold text-text">{row.storeName}</strong> como {roleLabel(role, agency).toLowerCase()}.{" "}
        {roleDescription(role, agency)}
      </p>
      <Card>
        <InviteForm token={token} storeName={row.storeName} loggedAs={user ? { name: user.name, email: user.email } : null} />
      </Card>
    </>
  );
}
