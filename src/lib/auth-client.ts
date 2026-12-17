"use client";

import { createAuthClient } from "better-auth/react";

/** Cliente de login no navegador. Fala com /api/auth, onde vale o limite de tentativas. */
export const authClient = createAuthClient();

const MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "E-mail ou senha incorretos.",
  USER_ALREADY_EXISTS: "Já existe uma conta com este e-mail. Entre com ela.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "Já existe uma conta com este e-mail. Entre com ela.",
  PASSWORD_TOO_SHORT: "A senha precisa ter pelo menos 8 caracteres.",
  PASSWORD_TOO_LONG: "A senha pode ter no máximo 128 caracteres.",
  INVALID_EMAIL: "Informe um e-mail válido.",
};

export function authErrorMessage(err: { code?: string; status?: number } | null | undefined): string {
  if (!err) return "Algo deu errado. Tente de novo.";
  if (err.status === 429) return "Muitas tentativas. Aguarde um minuto e tente de novo.";
  return (err.code && MESSAGES[err.code]) || "Não foi possível concluir agora. Tente de novo.";
}
