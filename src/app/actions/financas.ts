"use server";

import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/actor";
import { db } from "@/server/db";
import { userMessage } from "@/server/errors";
import {
  createExpense,
  deleteExpense,
  launchCommission,
  payExpense,
  unpayExpense,
  type ExpenseInput,
} from "@/server/finance";

type Result = { ok: true } | { ok: false; error: string };

async function run(fn: (actor: Awaited<ReturnType<typeof requireActor>>["actor"]) => Promise<unknown>): Promise<Result> {
  const { actor } = await requireActor("finance.edit");
  try {
    await fn(actor);
  } catch (err) {
    return { ok: false, error: userMessage(err) };
  }
  revalidatePath("/app", "layout");
  return { ok: true };
}

export async function createExpenseAction(input: ExpenseInput) {
  return run((actor) => createExpense(db, actor, input));
}

export async function payExpenseAction(id: string) {
  return run((actor) => payExpense(db, actor, id));
}

export async function unpayExpenseAction(id: string) {
  return run((actor) => unpayExpense(db, actor, id));
}

export async function deleteExpenseAction(id: string) {
  return run((actor) => deleteExpense(db, actor, id));
}

export async function launchCommissionAction(professionalId: string, month: string) {
  return run((actor) => launchCommission(db, actor, professionalId, month));
}
