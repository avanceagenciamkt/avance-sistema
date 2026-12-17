"use server";

import { formValues, type FormValues } from "@/lib/form";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireActor } from "@/server/auth/actor";
import { createCustomer, deleteCustomer, updateCustomer } from "@/server/customers";
import { db } from "@/server/db";
import { userMessage } from "@/server/errors";

export type CustomerFormState = { error?: string; values?: FormValues } | undefined;

function readForm(form: FormData) {
  return {
    name: String(form.get("name") ?? ""),
    phone: String(form.get("phone") ?? "") || undefined,
    birthday: String(form.get("birthday") ?? "") || undefined,
    notes: String(form.get("notes") ?? ""),
    marketingConsent: form.get("marketingConsent") === "on",
  };
}

export async function saveCustomerAction(_: CustomerFormState, form: FormData): Promise<CustomerFormState> {
  const { actor } = await requireActor("customers.edit");
  const id = String(form.get("id") ?? "");
  let savedId: string;
  try {
    savedId = id
      ? (await updateCustomer(db, actor, id, readForm(form))).id
      : (await createCustomer(db, actor, readForm(form))).id;
  } catch (err) {
    return { error: userMessage(err), values: formValues(form) };
  }
  revalidatePath("/app", "layout");
  redirect(`/app/clientes/${savedId}`);
}

export async function deleteCustomerAction(_: CustomerFormState, form: FormData): Promise<CustomerFormState> {
  const { actor } = await requireActor("customers.delete");
  const id = String(form.get("id") ?? "");
  if (form.get("confirm") !== "EXCLUIR") return { error: "Digite EXCLUIR para confirmar." };
  try {
    await deleteCustomer(db, actor, id);
  } catch (err) {
    return { error: userMessage(err) };
  }
  revalidatePath("/app", "layout");
  redirect("/app/clientes?excluido=1");
}
