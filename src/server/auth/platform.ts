import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/server/db";
import { asPlatformAdmin } from "@/server/platform";
import { getCurrentUser, requireStore } from "./session";

/** Administrador da AVANCE logado, ou null. */
export const getPlatformAdmin = cache(async () => {
  const user = await getCurrentUser();
  return user ? asPlatformAdmin(db, user) : null;
});

/** Toda tela e ação do painel da AVANCE passa por aqui. */
export async function requirePlatformAdmin() {
  await requireStore();
  const admin = await getPlatformAdmin();
  if (!admin) redirect("/app");
  return admin;
}
