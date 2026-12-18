import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getStoreContext, requireUser } from "@/server/auth/session";
import { canCreateSegment } from "@/server/stores";
import { Card } from "@/ui/surface";
import { NewStoreForm } from "./new-store-form";

export const metadata: Metadata = { title: "Nova loja" };

export default async function NewStorePage({ searchParams }: PageProps<"/nova-loja">) {
  const user = await requireUser();
  const closed = canCreateSegment(user.email, "agencia");
  const another = (await searchParams).outra === "1";
  // Quem já tem loja só volta aqui para criar outra se puder criar os tipos fechados (agência).
  if ((await getStoreContext()) && !(closed && another)) redirect("/app");
  return (
    <>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Olá, {user.name.split(" ")[0]}</h1>
      <p className="mb-6 text-text-2">{another ? "Cadastre a nova loja." : "Falta só cadastrar a sua loja."}</p>
      <Card>
        <NewStoreForm allSegments={closed} />
      </Card>
    </>
  );
}