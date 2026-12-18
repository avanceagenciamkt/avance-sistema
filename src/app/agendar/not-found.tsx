import { Card, EmptyState } from "@/ui/surface";

export default function BookingNotFound() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md items-center px-4">
      <Card className="w-full">
        <EmptyState title="Agendamento não encontrado">
          Confira o link. Se ele veio da loja, o agendamento online pode estar desligado: fale direto com ela.
        </EmptyState>
      </Card>
    </main>
  );
}
