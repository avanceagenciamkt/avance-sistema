import { formatBRL } from "@/lib/money";
import { Badge } from "@/ui/surface";

/** Diferença do fechamento: zero confere, negativo faltou, positivo sobrou. */
export function DifferenceBadge({ cents }: { cents: number }) {
  if (cents === 0) return <Badge tone="success">Conferido</Badge>;
  if (cents < 0) return <Badge tone="danger">Faltou {formatBRL(-cents)}</Badge>;
  return <Badge tone="warning">Sobrou {formatBRL(cents)}</Badge>;
}
