"use client";

import Link from "next/link";
import { useState, useTransition, type FormEvent } from "react";
import { resetPasswordAction } from "@/app/actions/equipe";
import { Button } from "@/ui/button";
import { TextField } from "@/ui/field";
import { Alert } from "@/ui/surface";

export function ResetForm({ token }: { token: string }) {
  const [error, setError] = useState<string>();
  const [done, setDone] = useState<string | null>();
  const [pending, start] = useTransition();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const password = String(f.get("password") ?? "");
    if (password !== String(f.get("confirm") ?? "")) return setError("As duas senhas não são iguais.");
    setError(undefined);
    start(async () => {
      const r = await resetPasswordAction(token, password);
      if (!r.ok) return setError(r.error);
      setDone(r.data.email);
    });
  }

  if (done !== undefined) {
    return (
      <div className="flex flex-col gap-4">
        <Alert tone="success">{done ? `Senha de ${done} trocada.` : "Senha trocada."} Os aparelhos que estavam conectados foram desconectados.</Alert>
        <Link href="/entrar" className="font-medium text-accent underline-offset-4 hover:underline">
          Entrar agora
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <TextField label="Nova senha" name="password" type="password" autoComplete="new-password" required hint="Pelo menos 8 caracteres." />
      <TextField label="Repita a senha" name="confirm" type="password" autoComplete="new-password" required />
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Salvando…" : "Salvar nova senha"}
      </Button>
    </form>
  );
}
