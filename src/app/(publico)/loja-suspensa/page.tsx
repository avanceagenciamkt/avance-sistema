import type { Metadata } from "next";
import { signOutAction } from "@/app/actions/auth";
import { Button } from "@/ui/button";
import { Card } from "@/ui/surface";

export const metadata: Metadata = { title: "Acesso suspenso" };

export default function SuspendedPage() {
  return (
    <>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Acesso suspenso</h1>
      <p className="mb-6 text-text-2">Os dados da sua loja estão guardados e nada foi apagado.</p>
      <Card>
        <p>Para reativar, fale com a AVANCE.</p>
        <form action={signOutAction} className="mt-4">
          <Button type="submit" variant="secondary">
            Sair
          </Button>
        </form>
      </Card>
    </>
  );
}
