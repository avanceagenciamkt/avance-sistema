import { Lock } from "lucide-react";
import type { Metadata } from "next";
import { LinkButton } from "@/ui/button";
import { Card, EmptyState } from "@/ui/surface";

export const metadata: Metadata = { title: "Sem permissão" };

export default function NoPermissionPage() {
  return (
    <Card>
      <EmptyState icon={<Lock />} title="Você não tem acesso a esta área">
        Peça ao dono da loja para liberar, se precisar.
        <div className="mt-4">
          <LinkButton href="/app" variant="secondary">
            Voltar ao início
          </LinkButton>
        </div>
      </EmptyState>
    </Card>
  );
}
