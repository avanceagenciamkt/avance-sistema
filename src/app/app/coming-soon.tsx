import { Hammer } from "lucide-react";
import { Card, EmptyState, PageHeader } from "@/ui/surface";

/** Tela provisória das áreas que ainda serão construídas (ordem em docs/ARQUITETURA.md). */
export function ComingSoon({ title, description, next }: { title: string; description: string; next: string }) {
  return (
    <>
      <PageHeader title={title} description={description} />
      <Card>
        <EmptyState icon={<Hammer />} title="Em construção">
          {next}
        </EmptyState>
      </Card>
    </>
  );
}
