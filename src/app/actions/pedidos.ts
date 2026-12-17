"use server";

import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/actor";
import { db } from "@/server/db";
import type { PaymentMethod } from "@/server/db/schema";
import { userMessage } from "@/server/errors";
import { completeOrder, createOrder, setOrderStatus, type OrderInput } from "@/server/orders";
import type { SaleResult } from "@/server/sales";

type Result<T = null> = { ok: true; data: T } | { ok: false; error: string };

export async function createOrderAction(input: OrderInput): Promise<Result<{ id: string; day: string }>> {
  const { actor } = await requireActor("orders.edit");
  try {
    const o = await createOrder(db, actor, input);
    revalidatePath("/app", "layout");
    return { ok: true, data: { id: o.id, day: input.day } };
  } catch (err) {
    return { ok: false, error: userMessage(err) };
  }
}

export async function setOrderStatusAction(id: string, status: "preparing" | "ready" | "canceled"): Promise<Result> {
  const { actor } = await requireActor("orders.edit");
  try {
    await setOrderStatus(db, actor, id, status);
  } catch (err) {
    return { ok: false, error: userMessage(err) };
  }
  revalidatePath("/app", "layout");
  return { ok: true, data: null };
}

export async function completeOrderAction(
  id: string,
  input: { paymentMethod: PaymentMethod; giveStamp: boolean },
): Promise<Result<SaleResult>> {
  const { actor } = await requireActor("orders.edit");
  try {
    const data = await completeOrder(db, actor, id, input);
    revalidatePath("/app", "layout");
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: userMessage(err, "Não foi possível concluir. Nada foi gravado; tente de novo.") };
  }
}
