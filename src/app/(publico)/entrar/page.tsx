import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth/session";
import { Card } from "@/ui/surface";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Entrar" };

/** Só volta para páginas internas conhecidas (evita mandar a pessoa para outro site). */
function safeBack(v: unknown): string | undefined {
  return typeof v === "string" && /^\/convite\/[\w-]{20,100}$/.test(v) ? v : undefined;
}

export default async function SignInPage({ searchParams }: PageProps<"/entrar">) {
  const back = safeBack((await searchParams).voltar);
  if (await getCurrentUser()) redirect(back ?? "/app");
  return (
    <>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Entrar</h1>
      <p className="mb-6 text-text-2">Acesse a sua loja.</p>
      <Card>
        <SignInForm back={back} />
      </Card>
      <p className="mt-6 text-center text-sm text-text-2">
        Ainda não tem conta?{" "}
        <Link href="/cadastro" className="font-medium text-accent underline-offset-4 hover:underline">
          Cadastre a sua loja
        </Link>
      </p>
    </>
  );
}
