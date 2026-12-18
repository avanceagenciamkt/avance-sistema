import { Card, EmptyState } from "@/ui/surface";

export default function OrderNotFound() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md items-center px-4">
      <Card className="w-full">
        <EmptyState title="Página não encontrada">
          Confira o link. Se ele veio da loja, os pedidos online podem estar desligados: fale direto com ela.
        </EmptyState>
      </Card>
    </main>
  );
}
