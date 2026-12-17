import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getStoreContext, requireUser } from "@/server/auth/session";
import { Card } from "@/ui/surface";
import { NewStoreForm } from "./new-store-form";

export const metadata: Metadata = { title: "Nova loja" };

export default async function NewStorePage() {
  const user = await requireUser();
  if (await getStoreContext()) redirect("/app");
  return (
    <>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Olá, {user.name.split(" ")[0]}</h1>
      <p className="mb-6 text-text-2">Falta só cadastrar a sua loja.</p>
      <Card>
        <NewStoreForm />
      </Card>
    </>
  );
}
