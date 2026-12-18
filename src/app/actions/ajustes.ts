"use server";

import { formValues, type FormValues } from "@/lib/form";

import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/actor";
import { createService, updateLoyaltySettings, updateService } from "@/server/catalog";
import { db } from "@/server/db";
import { saveProfessional } from "@/server/team";
import { updateAppearance } from "@/server/stores";
import { userMessage } from "@/server/errors";

export type SettingsFormState = { error?: string; saved?: number; values?: FormValues } | undefined;

export async function saveServiceAction(_: SettingsFormState, form: FormData): Promise<SettingsFormState> {
  const { actor } = await requireActor("settings.edit");
  const id = String(form.get("id") ?? "");
  const input = {
    name: String(form.get("name") ?? ""),
    price: String(form.get("price") ?? ""),
    durationMin: String(form.get("durationMin") ?? "") || undefined,
    active: id ? form.get("active") === "on" : true,
  };
  try {
    if (id) await updateService(db, actor, id, input);
    else await createService(db, actor, input);
  } catch (err) {
    return { error: userMessage(err), values: formValues(form) };
  }
  revalidatePath("/app", "layout");
  return { saved: Date.now() };
}

export async function saveProfessionalAction(_: SettingsFormState, form: FormData): Promise<SettingsFormState> {
  const { actor } = await requireActor("settings.edit");
  const id = String(form.get("id") ?? "") || null;
  try {
    await saveProfessional(db, actor, id, {
      name: String(form.get("name") ?? ""),
      active: id ? form.get("active") === "on" : true,
      commissionPercent: Number(String(form.get("commissionPercent") ?? "0").trim() || "0"),
    });
  } catch (err) {
    return { error: userMessage(err), values: formValues(form) };
  }
  revalidatePath("/app", "layout");
  return { saved: Date.now() };
}

export async function saveLoyaltyAction(_: SettingsFormState, form: FormData): Promise<SettingsFormState> {
  const { actor } = await requireActor("settings.edit");
  try {
    await updateLoyaltySettings(db, actor, {
      enabled: form.get("enabled") === "on",
      total: String(form.get("total") ?? ""),
      reward: String(form.get("reward") ?? ""),
    });
  } catch (err) {
    return { error: userMessage(err), values: formValues(form) };
  }
  revalidatePath("/app", "layout");
  return { saved: Date.now() };
}

export async function saveAppearanceAction(_: SettingsFormState, form: FormData): Promise<SettingsFormState> {
  const { actor } = await requireActor("settings.edit");
  const logoMode = String(form.get("logoMode") ?? "keep");
  try {
    await updateAppearance(db, actor, {
      accentColor: String(form.get("accentColor") ?? ""),
      logo: logoMode === "remove" ? null : logoMode === "set" ? String(form.get("logo") ?? "") : undefined,
    });
  } catch (err) {
    return { error: userMessage(err) };
  }
  revalidatePath("/app", "layout");
  return { saved: Date.now() };
}