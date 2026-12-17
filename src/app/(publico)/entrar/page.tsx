import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth/session";
import { Card } from "@/ui/surface";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Entrar" };

export default async function SignInPage() {
  if (await getCurrentUser()) redirect("/app");
  return (
    <>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Entrar</h1>
      <p className="mb-6 text-text-2">Acesse a sua loja.</p>
      <Card>
        <SignInForm />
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
