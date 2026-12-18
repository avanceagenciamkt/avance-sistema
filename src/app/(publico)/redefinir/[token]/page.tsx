import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/server/db";
import { readLink } from "@/server/members";
import { Card } from "@/ui/surface";
import { ResetForm } from "./reset-form";

export const metadata: Metadata = { title: "Nova senha", robots: { index: false } };

export default async function ResetPage({ params }: PageProps<"/redefinir/[token]">) {
  const { token } = await params;
  const row = await readLink(db, token, "reset");
  if (!row) {
    return (
      <>
        <h1 className="mb-1 text-2xl font-semibold tracking-tight">Link inválido</h1>
        <Card>
          <p className="text-text-2">Este link já foi usado ou venceu (vale por 24 horas). Peça um novo a quem administra a loja.</p>
        </Card>
        <p className="mt-6 text-center text-sm text-text-2">
          <Link href="/entrar" className="font-medium text-accent underline-offset-4 hover:underline">
            Ir para Entrar
          </Link>
        </p>
      </>
    );
  }
  return (
    <>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Crie uma nova senha</h1>
      <p className="mb-6 text-text-2">Acesso a {row.storeName}. Depois de salvar, entre com o seu e-mail e a senha nova.</p>
      <Card>
        <ResetForm token={token} />
      </Card>
    </>
  );
}
