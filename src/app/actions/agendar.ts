"use server";

import { headers } from "next/headers";
import { after } from "next/server";
import {
  availability,
  cancelOnlineBooking,
  createOnlineBooking,
  findBookingStore,
  type OnlineBookingInput,
} from "@/server/booking";
import { db } from "@/server/db";
import { RuleError, userMessage } from "@/server/errors";
import { clientIp } from "@/server/public-link";
import { bookingMessage, notifyStore } from "@/server/push";
import type { OpenDay } from "@/ui/day-time-picker";
import type { Result } from "./agencia";

/* Ações públicas: sem login. Tudo é conferido de novo no servidor, a partir do endereço da loja. */

const CLOSED = "O agendamento online desta loja não está disponível agora. Fale com a loja.";

async function openStore(slug: string) {
  const store = await findBookingStore(db, String(slug));
  if (!store) throw new RuleError(CLOSED);
  return store;
}

/** Avisa a loja depois de responder ao cliente: ele não espera o envio, nem perde o horário se ele falhar. */
function alertStore(storeId: string, appointmentId: string) {
  after(async () => {
    try {
      await notifyStore(db, storeId, "agenda.edit", await bookingMessage(db, appointmentId));
    } catch (err) {
      console.error("aviso de horário", err);
    }
  });
}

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
    const { id, token } = await createOnlineBooking(db, store, input, { ip: clientIp(await headers()) });
    alertStore(store.id, id);
    return { ok: true, data: { token } };
  } catch (err) {
    return { ok: false, error: userMessage(err, "Não foi possível marcar agora. Tente de novo.") };
  }
}

export async function cancelBookingAction(slug: string, token: string): Promise<Result> {
  try {
    const store = await openStore(slug);
    alertStore(store.id, await cancelOnlineBooking(db, store.id, String(token)));
    return { ok: true, data: null };
  } catch (err) {
    return { ok: false, error: userMessage(err, "Não foi possível cancelar agora. Tente de novo.") };
  }
}
