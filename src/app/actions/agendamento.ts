"use server";

import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/actor";
import { addClosure, removeClosure, saveBookingSettings, type BookingSettingsInput } from "@/server/booking";
import { db } from "@/server/db";
import { userMessage } from "@/server/errors";
import type { Result } from "./agencia";

async function attempt(fn: () => Promise<void>): Promise<Result> {
  try {
    await fn();
    revalidatePath("/app", "layout");
    return { ok: true, data: null };
  } catch (err) {
    return { ok: false, error: userMessage(err) };
  }
}

export async function saveBookingSettingsAction(input: BookingSettingsInput) {
  const { actor } = await requireActor("settings.edit");
  return attempt(() => saveBookingSettings(db, actor, input));
}

export async function addClosureAction(input: { professionalId: string | null; startDay: string; endDay: string }) {
  const { actor } = await requireActor("settings.edit");
  return attempt(() => addClosure(db, actor, input));
}

export async function removeClosureAction(id: string) {
  const { actor } = await requireActor("settings.edit");
  return attempt(() => removeClosure(db, actor, id));
}
