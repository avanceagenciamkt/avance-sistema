"use server";

import { formValues, type FormValues } from "@/lib/form";

import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ACTIVE_STORE_COOKIE, requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import { memberships } from "@/server/db/schema";
import { canCreateSegment, createStoreForUser, newStoreSchema } from "@/server/stores";

export type StoreFormState = { error?: string; fields?: Record<string, string>; values?: FormValues } | undefined;

export async function createStoreAction(_: StoreFormState, form: FormData): Promise<StoreFormState> {
  const user = await requireUser();
  const parsed = newStoreSchema.safeParse({
    storeName: form.get("storeName"),
    segment: form.get("segment"),
  });
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues) fields[String(issue.path[0])] ??= issue.message;
    return { fields, values: formValues(form) };
  }

  if (!canCreateSegment(user.email, parsed.data.segment)) {
    return { fields: { segment: "Este tipo de negócio não está disponível." }, values: formValues(form) };
  }

  let storeId: string;
  try {
    storeId = (await createStoreForUser(db, user.id, parsed.data)).id;
  } catch (err) {
    console.error("createStoreAction", err);
    return { error: "Não foi possível criar a loja agora. Tente de novo em instantes.", values: formValues(form) };
  }

  (await cookies()).set(ACTIVE_STORE_COOKIE, storeId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  redirect("/app");
}

/** Troca a loja ativa (para quem participa de mais de uma). */
export async function switchStoreAction(storeId: string) {
  const user = await requireUser();
  const [m] = await db
    .select({ id: memberships.id })
    .from(memberships)
    .where(and(eq(memberships.userId, user.id), eq(memberships.storeId, storeId)));
  if (!m) return;
  (await cookies()).set(ACTIVE_STORE_COOKIE, storeId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  redirect("/app");
}