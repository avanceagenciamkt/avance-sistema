"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/server/auth/auth";
import { ACTIVE_STORE_COOKIE } from "@/server/auth/session";

export async function signOutAction() {
  await auth.api.signOut({ headers: await headers() });
  (await cookies()).delete(ACTIVE_STORE_COOKIE);
  redirect("/entrar");
}
