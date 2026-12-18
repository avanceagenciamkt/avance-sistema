"use server";

import { headers } from "next/headers";
import { auth } from "@/server/auth/auth";
import { db } from "@/server/db";
import { RuleError, userMessage } from "@/server/errors";
import { notifyDevice, removeSubscription, saveSubscription, type SubscriptionInput } from "@/server/push";
import type { Result } from "./agencia";

/** Os avisos são do aparelho e da sessão: basta estar conectado. */
async function current() {
  const s = await auth.api.getSession({ headers: await headers() });
  if (!s) throw new RuleError("Entre de novo para ligar os avisos.");
  return { userId: s.user.id, sessionId: s.session.id };
}

async function attempt(fn: () => Promise<void>, fallback: string): Promise<Result> {
  try {
    await fn();
    return { ok: true, data: null };
  } catch (err) {
    return { ok: false, error: userMessage(err, fallback) };
  }
}

export async function enableAlertsAction(subscription: SubscriptionInput) {
  return attempt(async () => saveSubscription(db, await current(), subscription), "Não foi possível ligar os avisos. Tente de novo.");
}

export async function disableAlertsAction(endpoint: string) {
  return attempt(async () => removeSubscription(db, (await current()).userId, String(endpoint)), "Não foi possível desligar os avisos.");
}

export async function testAlertAction(endpoint: string) {
  return attempt(async () => {
    const sent = await notifyDevice(db, (await current()).userId, String(endpoint), {
      title: "Aviso de teste",
      body: "Está funcionando. É assim que chega um pedido novo.",
      url: "/app",
      tag: "teste",
    });
    if (!sent) throw new RuleError("O aviso não saiu. Desligue, ligue de novo e repita o teste.");
  }, "O aviso não saiu. Tente de novo.");
}
