"use server";

import { revalidatePath } from "next/cache";
import { phoneFor, requireActor } from "@/server/auth/actor";
import { createCustomer, searchCustomers } from "@/server/customers";
import { db } from "@/server/db";
import { userMessage } from "@/server/errors";
import { redeemReward, registerSale, voidSale, type SaleInput, type SaleResult } from "@/server/sales";

export type CustomerOption = { id: string; name: string; phone: string | null; stamps: number };

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

export async function searchCustomersAction(q: string): Promise<CustomerOption[]> {
  const { ctx } = await requireActor("customers.view");
  const rows = await searchCustomers(db, ctx.store.id, String(q ?? "").slice(0, 60), 8);
  return rows.map((c) => ({ id: c.id, name: c.name, phone: phoneFor(ctx.role, c.phone), stamps: c.stamps }));
}

export async function quickCreateCustomerAction(input: { name: string; phone: string }): Promise<Result<CustomerOption>> {
  const { ctx, actor } = await requireActor("customers.edit");
  try {
    const c = await createCustomer(db, actor, { name: input.name, phone: input.phone || undefined });
    revalidatePath("/app", "layout");
    return { ok: true, data: { id: c.id, name: c.name, phone: phoneFor(ctx.role, c.phone), stamps: c.stamps } };
  } catch (err) {
    return { ok: false, error: userMessage(err) };
  }
}

export async function registerSaleAction(input: SaleInput): Promise<Result<SaleResult>> {
  const { actor } = await requireActor("sales.create");
  try {
    const data = await registerSale(db, actor, input);
    revalidatePath("/app", "layout");
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: userMessage(err, "Não foi possível registrar a venda. Nada foi gravado; tente de novo.") };
  }
}

export async function voidSaleAction(saleId: string, reason: string): Promise<Result<{ stampRemoved: boolean }>> {
  const { actor } = await requireActor("sales.refund");
  try {
    const data = await voidSale(db, actor, saleId, reason);
    revalidatePath("/app", "layout");
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: userMessage(err) };
  }
}

export async function redeemRewardAction(customerId: string): Promise<Result<{ stamps: number }>> {
  const { actor } = await requireActor("rewards.redeem");
  try {
    const data = await redeemReward(db, actor, customerId);
    revalidatePath("/app", "layout");
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: userMessage(err) };
  }
}
