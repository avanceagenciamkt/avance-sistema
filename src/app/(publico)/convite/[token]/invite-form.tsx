"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { acceptInviteAction } from "@/app/actions/equipe";
import { authClient, authErrorMessage } from "@/lib/auth-client";
import { Button } from "@/ui/button";
import { TextField } from "@/ui/field";
import { Alert } from "@/ui/surface";

/** Quem já está logado aceita com um toque; quem é novo cria o acesso (nome, e-mail e senha). */
export function InviteForm({ token, storeName, loggedAs }: { token: string; storeName: string; loggedAs: { name: string; email: string } | null }) {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function accept() {
    const r = await acceptInviteAction(token);
    if (!r.ok) {
      setError(r.error);
      setPending(false);
      return;
    }
    router.replace("/app");
    router.refresh();
  }

  if (loggedAs) {
    return (
      <div className="flex flex-col gap-4">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <p className="text-[15px]">
          Você está conectado como <strong className="font-semibold">{loggedAs.name}</strong> ({loggedAs.email}).
        </p>
        <Button
          size="lg"
          disabled={pending}
          onClick={() => {
            setPending(true);
            setError(undefined);
            void accept();
          }}
        >
          {pending ? "Entrando…" : `Entrar em ${storeName}`}
        </Button>
        <p className="text-sm text-text-2">
          Não é você?{" "}
          <button
            type="button"
            className="font-medium text-accent underline-offset-4 hover:underline"
            onClick={async () => {
              await authClient.signOut();
              router.refresh();
            }}
          >
            Sair e usar outra conta
          </button>
        </p>
      </div>
    );
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const name = String(f.get("name") ?? "").trim();
    const email = String(f.get("email") ?? "").trim();
    const password = String(f.get("password") ?? "");
    if (name.length < 2) return setError("Informe o seu nome.");
    if (!/^\S+@\S+\.\S+$/.test(email)) return setError("Informe um e-mail válido.");
    if (password.length < 8) return setError("A senha precisa ter pelo menos 8 caracteres.");
    setPending(true);
    setError(undefined);
    const { error } = await authClient.signUp.email({ name, email, password });
    if (error) {
      setError(authErrorMessage(error));
      setPending(false);
      return;
    }
    await accept();
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <TextField label="Seu nome" name="name" autoComplete="name" required />
      <TextField label="E-mail" name="email" type="email" inputMode="email" autoComplete="email" required />
      <TextField label="Crie uma senha" name="password" type="password" autoComplete="new-password" required hint="Pelo menos 8 caracteres. Só você vai saber." />
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Criando o seu acesso…" : "Criar acesso e entrar"}
      </Button>
      <p className="text-center text-sm text-text-2">
        Já tem conta no sistema?{" "}
        <Link href={`/entrar?voltar=/convite/${token}`} className="font-medium text-accent underline-offset-4 hover:underline">
          Entre com ela
        </Link>{" "}
        para aceitar.
      </p>
    </form>
  );
}
