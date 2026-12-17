"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ACTIVE_STORE_COOKIE, requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import { createStoreForUser, newStoreSchema } from "@/server/stores";

export type StoreFormState = { error?: string; fields?: Record<string, string> } | undefined;

export async function createStoreAction(_: StoreFormState, form: FormData): Promise<StoreFormState> {
  const user = await requireUser();
  const parsed = newStoreSchema.safeParse({
    storeName: form.get("storeName"),
    segment: form.get("segment"),
  });
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues) fields[String(issue.path[0])] ??= issue.message;
    return { fields };
  }

  let storeId: string;
  try {
    storeId = (await createStoreForUser(db, user.id, parsed.data)).id;
  } catch (err) {
    console.error("createStoreAction", err);
    return { error: "Não foi possível criar a loja agora. Tente de novo em instantes." };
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
