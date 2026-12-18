"use server";

import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/actor";
import { db } from "@/server/db";
import { userMessage } from "@/server/errors";
import { acceptOrder, saveOrderSettings, setSoldOut, type OrderSettingsInput } from "@/server/online-orders";
import { setProductPhoto } from "@/server/photos";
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

export async function saveOrderSettingsAction(input: OrderSettingsInput) {
  const { actor } = await requireActor("settings.edit");
  return attempt(() => saveOrderSettings(db, actor, input));
}

export async function setProductPhotoAction(serviceId: string, dataUrl: string | null): Promise<Result<{ photoId: string | null }>> {
  const { actor } = await requireActor("settings.edit");
  try {
    const photoId = await setProductPhoto(db, actor, serviceId, dataUrl);
    revalidatePath("/app", "layout");
    return { ok: true, data: { photoId } };
  } catch (err) {
    return { ok: false, error: userMessage(err, "Não foi possível salvar a foto. Tente de novo.") };
  }
}

export async function acceptOrderAction(id: string) {
  const { actor } = await requireActor("orders.edit");
  return attempt(() => acceptOrder(db, actor, id));
}

export async function setSoldOutAction(serviceId: string, soldOut: boolean) {
  const { actor } = await requireActor("orders.edit");
  return attempt(() => setSoldOut(db, actor, serviceId, soldOut));
}
