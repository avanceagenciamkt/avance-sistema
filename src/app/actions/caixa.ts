"use server";

import { formValues, type FormValues } from "@/lib/form";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireActor } from "@/server/auth/actor";
import { can } from "@/server/auth/permissions";
import { addMovement, closeCash, openCash } from "@/server/cash";
import { db } from "@/server/db";
import { userMessage } from "@/server/errors";

export type CashFormState = { error?: string; done?: number; values?: FormValues } | undefined;

export async function openCashAction(_: CashFormState, form: FormData): Promise<CashFormState> {
  const { actor } = await requireActor("cash.operate");
  try {
    await openCash(db, actor, { opening: String(form.get("opening") ?? "") });
  } catch (err) {
    return { error: userMessage(err), values: formValues(form) };
  }
  revalidatePath("/app", "layout");
  return { done: Date.now() };
}

export async function movementAction(_: CashFormState, form: FormData): Promise<CashFormState> {
  const { actor } = await requireActor("cash.operate");
  const type = form.get("type") === "sangria" ? "sangria" : "suprimento";
  try {
    await addMovement(db, actor, {
      type,
      amount: String(form.get("amount") ?? ""),
      reason: String(form.get("reason") ?? ""),
    });
  } catch (err) {
    return { error: userMessage(err), values: formValues(form) };
  }
  revalidatePath("/app", "layout");
  return { done: Date.now() };
}

export async function closeCashAction(_: CashFormState, form: FormData): Promise<CashFormState> {
  const { actor } = await requireActor("cash.operate");
  let sessionId: string;
  try {
    const r = await closeCash(db, actor, {
      counted: String(form.get("counted") ?? ""),
      notes: String(form.get("notes") ?? ""),
    });
    sessionId = r.session.id;
  } catch (err) {
    return { error: userMessage(err), values: formValues(form) };
  }
  revalidatePath("/app", "layout");
  // Quem vê relatórios vai direto para a conferência; os demais não veem o esperado.
  redirect(can(actor.role, "reports.view") ? `/app/caixa/${sessionId}` : "/app/caixa?fechado=1");
}
