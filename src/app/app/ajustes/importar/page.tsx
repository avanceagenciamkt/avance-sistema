import type { Metadata } from "next";
import { requireStore } from "@/server/auth/session";
import { Card, CardHeader, PageHeader } from "@/ui/surface";
import { ImportFlow } from "./import-client";

export const metadata: Metadata = { title: "Importar dados" };

export default async function ImportarPage() {
  const { store } = await requireStore("settings.edit");
  return (
    <>
      <PageHeader back={{ href: "/app/ajustes", label: "Ajustes" }} title="Importar dados" description={store.name} />
      <Card className="max-w-2xl">
        <CardHeader
          title="Trazer os dados do app antigo"
          description="No app Cartão Fidelidade, abra Ajustes > Dados e toque em Exportar backup. Depois escolha aqui o arquivo .json. Antes de gravar, você vê o que vai entrar."
        />
        <ImportFlow />
      </Card>
    </>
  );
}
