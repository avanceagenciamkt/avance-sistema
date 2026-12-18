import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { isDay } from "@/lib/dates";
import { ACTIVE_STORE_COOKIE, requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import { memberships } from "@/server/db/schema";

/** Toque num aviso: abre a loja certa, para quem participa de mais de uma, no dia do pedido ou horário. */
export async function GET(request: NextRequest) {
  const user = await requireUser();
  const q = request.nextUrl.searchParams;
  const storeId = q.get("loja") ?? "";
  const page = q.get("ir") === "agenda" ? "agenda" : "pedidos";
  const day = q.get("dia");
  const [m] = await db
    .select({ id: memberships.id })
    .from(memberships)
    .where(and(eq(memberships.userId, user.id), eq(memberships.storeId, storeId)));
  if (!m) redirect("/app");
  (await cookies()).set(ACTIVE_STORE_COOKIE, storeId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  redirect(`/app/${page}${isDay(day) ? `?dia=${day}` : ""}`);
}
