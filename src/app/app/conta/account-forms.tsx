"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { changeEmailAction, changePasswordAction, updateNameAction } from "@/app/actions/equipe";
import { Button } from "@/ui/button";
import { TextField } from "@/ui/field";
import { Alert } from "@/ui/surface";

type Outcome = { tone: "success" | "danger"; text: string } | undefined;

function useForm() {
  const router = useRouter();
  const [msg, setMsg] = useState<Outcome>();
  const [pending, start] = useTransition();
  function run(fn: () => Promise<{ ok: true } | { ok: false; error: string }>, ok: string, after?: () => void) {
    setMsg(undefined);
    start(async () => {
      const r = await fn();
      if (!r.ok) return setMsg({ tone: "danger", text: r.error });
      setMsg({ tone: "success", text: ok });
      after?.();
      router.refresh();
    });
  }
  return { msg, setMsg, pending, run };
}

export function NameForm({ name }: { name: string }) {
  const { msg, pending, run } = useForm();
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const v = String(new FormData(e.currentTarget).get("name") ?? "");
        run(() => updateNameAction(v), "Nome salvo.");
      }}
    >
      {msg ? <Alert tone={msg.tone}>{msg.text}</Alert> : null}
      <TextField label="Seu nome" name="name" defaultValue={name} maxLength={60} autoComplete="name" required />
      <div>
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Salvando…" : "Salvar nome"}
        </Button>
      </div>
    </form>
  );
}

export function EmailForm() {
  const { msg, pending, run } = useForm();
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const form = e.currentTarget;
        const f = new FormData(form);
        run(
          () => changeEmailAction(String(f.get("email") ?? ""), String(f.get("password") ?? "")),
          "E-mail trocado. Use o novo e-mail na próxima vez que entrar.",
          () => form.reset(),
        );
      }}
    >
      {msg ? <Alert tone={msg.tone}>{msg.text}</Alert> : null}
      <TextField label="Novo e-mail" name="email" type="email" inputMode="email" autoComplete="email" required />
      <TextField label="Senha atual" name="password" type="password" autoComplete="current-password" required hint="Para confirmar que é você." />
      <div>
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Trocando…" : "Trocar e-mail"}
        </Button>
      </div>
    </form>
  );
}

export function PasswordForm() {
  const { msg, setMsg, pending, run } = useForm();
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const form = e.currentTarget;
        const f = new FormData(form);
        const next = String(f.get("next") ?? "");
        if (next !== String(f.get("confirm") ?? "")) return setMsg({ tone: "danger", text: "As duas senhas novas não são iguais." });
        run(() => changePasswordAction(String(f.get("current") ?? ""), next), "Senha trocada.", () => form.reset());
      }}
    >
      {msg ? <Alert tone={msg.tone}>{msg.text}</Alert> : null}
      <TextField label="Senha atual" name="current" type="password" autoComplete="current-password" required />
      <TextField label="Nova senha" name="next" type="password" autoComplete="new-password" required hint="Pelo menos 8 caracteres." />
      <TextField label="Repita a nova senha" name="confirm" type="password" autoComplete="new-password" required />
      <div>
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Trocando…" : "Trocar senha"}
        </Button>
      </div>
    </form>
  );
}
