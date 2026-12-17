import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth/session";
import { Card } from "@/ui/surface";
import { SignUpForm } from "./sign-up-form";

export const metadata: Metadata = { title: "Cadastrar loja" };

export default async function SignUpPage() {
  if (await getCurrentUser()) redirect("/app");
  return (
    <>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Cadastre a sua loja</h1>
      <p className="mb-6 text-text-2">Leva menos de um minuto. Você entra como dono.</p>
      <Card>
        <SignUpForm />
      </Card>
      <p className="mt-6 text-center text-sm text-text-2">
        Já tem conta?{" "}
        <Link href="/entrar" className="font-medium text-accent underline-offset-4 hover:underline">
          Entrar
        </Link>
      </p>
    </>
  );
}
