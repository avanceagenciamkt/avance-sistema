"use server";

import { headers } from "next/headers";
import {
  availability,
  cancelOnlineBooking,
  createOnlineBooking,
  findBookingStore,
  type OnlineBookingInput,
} from "@/server/booking";
import { db } from "@/server/db";
import { RuleError, userMessage } from "@/server/errors";
import type { Result } from "./agencia";

/* Ações públicas: sem login. Tudo é conferido de novo no servidor, a partir do endereço da loja. */

const CLOSED = "O agendamento online desta loja não está disponível agora. Fale com a loja.";

async function openStore(slug: string) {
  const store = await findBookingStore(db, String(slug));
  if (!store) throw new RuleError(CLOSED);
  return store;
}

export type OpenDay = { day: string; times: string[] };

export async function availabilityAction(
  slug: string,
  input: { serviceId: string; professionalId: string | null },
): Promise<Result<OpenDay[]>> {
  try {
    const store = await openStore(slug);
    const data = await availability(db, store, {
      serviceId: String(input.serviceId),
      professionalId: input.professionalId ? String(input.professionalId) : null,
    });
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: userMessage(err, "Não foi possível carregar os horários. Tente de novo.") };
  }
}

export async function bookAction(slug: string, input: OnlineBookingInput): Promise<Result<{ token: string }>> {
  try {
    const store = await openStore(slug);
    const h = await headers();
    const ip = h.get("x-nf-client-connection-ip") ?? h.get("x-forwarded-for")?.split(",")[0].trim() ?? null;
    const { token } = await createOnlineBooking(db, store, input, { ip });
    return { ok: true, data: { token } };
  } catch (err) {
    return { ok: false, error: userMessage(err, "Não foi possível marcar agora. Tente de novo.") };
  }
}

export async function cancelBookingAction(slug: string, token: string): Promise<Result> {
  try {
    const store = await openStore(slug);
    await cancelOnlineBooking(db, store.id, String(token));
    return { ok: true, data: null };
  } catch (err) {
    return { ok: false, error: userMessage(err, "Não foi possível cancelar agora. Tente de novo.") };
  }
}
