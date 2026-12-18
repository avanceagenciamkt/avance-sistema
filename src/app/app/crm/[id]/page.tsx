import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { centsToInput } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { localDay } from "@/lib/dates";
import { SEGMENT_INFO } from "@/lib/segments";
import { can } from "@/server/auth/permissions";
import { requireStore } from "@/server/auth/session";
import { getLead, leadScore } from "@/server/crm";
import { db } from "@/server/db";
import { LeadDetail } from "./lead-detail";

export const metadata: Metadata = { title: "Lead" };

export default async function LeadPage({ params }: PageProps<"/app/crm/[id]">) {
  const { store, role } = await requireStore("crm.edit");
  if (SEGMENT_INFO[store.segment].flow !== "projetos") redirect("/app");
  const data = await getLead(db, store.id, (await params).id);
  if (!data) notFound();
  const l = data.lead;
  return (
    <LeadDetail
      today={localDay()}
      seeMoney={can(role, "reports.view")}
      storeName={store.name}
      lead={{
        id: l.id,
        name: l.name,
        company: l.company,
        phone: l.phone,
        stage: l.stage,
        lostReason: l.lostReason,
        customerId: l.customerId,
        score: leadScore(l),
      }}
      values={{
        name: l.name,
        company: l.company ?? "",
        phone: l.phone ? formatPhone(l.phone) : "",
        email: l.email ?? "",
        source: l.source,
        value: l.valueCents ? centsToInput(l.valueCents) : "",
        hasBudget: l.hasBudget,
        isDecisionMaker: l.isDecisionMaker,
        hasNeed: l.hasNeed,
        hasTiming: l.hasTiming,
        nextAction: l.nextAction ?? "",
        nextActionDate: l.nextActionDate ?? "",
        notes: l.notes ?? "",
      }}
      events={data.events.map((e) => ({
        id: e.id,
        type: e.type,
        text: e.text,
        fromStage: e.fromStage,
        toStage: e.toStage,
        at: e.createdAt.toISOString(),
      }))}
    />
  );
}
