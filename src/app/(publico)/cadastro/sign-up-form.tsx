"use client";

import { useState, useTransition, type FormEvent } from "react";
import { createStoreAction } from "@/app/actions/store";
import { authClient, authErrorMessage } from "@/lib/auth-client";
import { SEGMENT_OPTIONS } from "@/lib/segments";
import { Button } from "@/ui/button";
import { SelectField, TextField } from "@/ui/field";
import { Alert } from "@/ui/surface";

type Errors = Partial<Record<"name" | "email" | "password" | "storeName" | "segment", string>>;

function validate(f: FormData): Errors {
  const e: Errors = {};
  if (String(f.get("name") ?? "").trim().length < 2) e.name = "Informe o seu nome.";
  if (!/^\S+@\S+\.\S+$/.test(String(f.get("email") ?? "").trim())) e.email = "Informe um e-mail válido.";
  if (String(f.get("password") ?? "").length < 8) e.password = "Use pelo menos 8 caracteres.";
  if (String(f.get("storeName") ?? "").trim().length < 2) e.storeName = "Informe o nome da loja.";
  if (!f.get("segment")) e.segment = "Escolha o tipo de negócio.";
  return e;
}

export function SignUpForm() {
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const [, startTransition] = useTransition();

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const found = validate(form);
    setErrors(found);
    setError(undefined);
    if (Object.keys(found).length) return;

    setPending(true);
    const { error } = await authClient.signUp.email({
      name: String(form.get("name")).trim(),
      email: String(form.get("email")).trim(),
      password: String(form.get("password")),
    });
    if (error) {
      setError(authErrorMessage(error));
      setPending(false);
      return;
    }

    startTransition(async () => {
      const res = await createStoreAction(undefined, form);
      // Só volta aqui se deu erro; no sucesso o servidor redireciona para /app.
      if (res?.fields) setErrors(res.fields);
      if (res?.error) setError(res.error);
      setPending(false);
    });
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <TextField label="Seu nome" name="name" autoComplete="name" required error={errors.name} />
      <TextField
        label="E-mail"
        name="email"
        type="email"
        inputMode="email"
        autoComplete="email"
        required
        error={errors.email}
      />
      <TextField
        label="Senha"
        name="password"
        type="password"
        autoComplete="new-password"
        required
        hint="Pelo menos 8 caracteres."
        error={errors.password}
      />
      <hr className="my-1 border-border" />
      <TextField label="Nome da loja" name="storeName" required error={errors.storeName} />
      <SelectField
        label="Tipo de negócio"
        name="segment"
        defaultValue=""
        required
        error={errors.segment}
        options={[{ value: "", label: "Escolha…" }, ...SEGMENT_OPTIONS]}
        hint="Define se a loja usa Agenda ou Pedidos. Dá para ajustar depois."
      />
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Criando a sua loja…" : "Criar conta e loja"}
      </Button>
    </form>
  );
}
