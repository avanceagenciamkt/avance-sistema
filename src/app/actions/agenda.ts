"use server";

import { revalidatePath } from "next/cache";
import {
  completeAppointment,
  createAppointment,
  setAppointmentStatus,
  updateAppointment,
  type AppointmentInput,
} from "@/server/agenda";
import { requireActor } from "@/server/auth/actor";
import { db } from "@/server/db";
import type { PaymentMethod } from "@/server/db/schema";
import { userMessage } from "@/server/errors";
import type { SaleResult } from "@/server/sales";

type Result<T = null> = { ok: true; data: T } | { ok: false; error: string };

export async function saveAppointmentAction(id: string | null, input: AppointmentInput): Promise<Result> {
  const { actor } = await requireActor("agenda.edit");
  try {
    if (id) await updateAppointment(db, actor, id, input);
    else await createAppointment(db, actor, input);
  } catch (err) {
    return { ok: false, error: userMessage(err) };
  }
  revalidatePath("/app", "layout");
  return { ok: true, data: null };
}

export async function setAppointmentStatusAction(
  id: string,
  status: "confirmed" | "canceled" | "no_show",
): Promise<Result> {
  const { actor } = await requireActor("agenda.edit");
  try {
    await setAppointmentStatus(db, actor, id, status);
  } catch (err) {
    return { ok: false, error: userMessage(err) };
  }
  revalidatePath("/app", "layout");
  return { ok: true, data: null };
}

export async function completeAppointmentAction(
  id: string,
  input: { paymentMethod: PaymentMethod; giveStamp: boolean },
): Promise<Result<SaleResult>> {
  const { actor } = await requireActor("agenda.edit");
  try {
    const data = await completeAppointment(db, actor, id, input);
    revalidatePath("/app", "layout");
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: userMessage(err, "Não foi possível concluir. Nada foi gravado; tente de novo.") };
  }
}
