import { AlertTriangle } from "lucide-react";
import Link from "next/link";
import { daysBetween, NOTICE_DAYS, situationOf } from "@/lib/billing";
import { formatDate, localDay } from "@/lib/dates";
import { db } from "@/server/db";
import { storeSubscription } from "@/server/platform";

const inDays = (n: number) => (n === 0 ? "hoje" : n === 1 ? "amanhã" : `em ${n} dias`);

/** Aviso de vencimento no alto das telas, só para o dono. */
export async function BillingNotice({ storeId }: { storeId: string }) {
  const b = await storeSubscription(db, storeId);
  if (!b?.dueOn) return null;
  const today = localDay();
  const left = daysBetween(today, b.dueOn);
  const situation = situationOf("active", b, today);
  let text: string;
  if (situation === "soon") text = `A mensalidade do sistema vence ${inDays(left)}.`;
  else if (situation === "late") text = `A mensalidade do sistema venceu em ${formatDate(b.dueOn)}.`;
  else if (situation === "trialOver") text = `Seu teste grátis terminou em ${formatDate(b.dueOn)}.`;
  else if (situation === "trial" && left <= NOTICE_DAYS) text = `Seu teste grátis termina ${inDays(left)}.`;
  else return null;
  return (
    <div
      role="status"
      className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-warning/20 bg-warning-soft px-4 py-2 text-warning"
    >
      <AlertTriangle aria-hidden className="size-[18px] shrink-0" />
      <span className="min-w-0 flex-1 basis-48 text-[15px] font-medium">{text}</span>
      <Link href="/app/assinatura" className="inline-flex h-9 items-center font-medium underline underline-offset-4">
        {b.plan === "monthly" ? "Ver como pagar" : "Ver detalhes"}
      </Link>
    </div>
  );
}
