"use server";

import { revalidatePath } from "next/cache";
import { requirePlatformAdmin } from "@/server/auth/platform";
import { db } from "@/server/db";
import { userMessage } from "@/server/errors";
import {
  registerPayment,
  savePlan,
  savePlatformSettings,
  setStoreStatus,
  voidPayment,
  type PaymentInput,
  type PlanInput,
  type PlatformAdmin,
} from "@/server/platform";
import type { Result } from "./agencia";

async function run<T>(fn: (admin: PlatformAdmin) => Promise<T>): Promise<Result<T>> {
  const admin = await requirePlatformAdmin();
  try {
    const data = await fn(admin);
    revalidatePath("/app", "layout");
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: userMessage(err) };
  }
}

export async function savePlanAction(storeId: string, input: PlanInput) {
  return run((admin) => savePlan(db, admin, storeId, input));
}

export async function registerPaymentAction(storeId: string, input: PaymentInput) {
  return run((admin) => registerPayment(db, admin, storeId, input));
}

export async function voidPaymentAction(storeId: string, paymentId: string) {
  return run((admin) => voidPayment(db, admin, storeId, paymentId));
}

export async function setStoreStatusAction(storeId: string, status: "active" | "suspended") {
  return run((admin) => setStoreStatus(db, admin, storeId, status === "active" ? "active" : "suspended"));
}

export async function savePlatformSettingsAction(input: { pixKey: string; pixName: string; whatsapp: string }) {
  return run((admin) => savePlatformSettings(db, admin, input));
}
