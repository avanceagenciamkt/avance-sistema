import type { Segment } from "@/server/db/schema";

type SegmentInfo = {
  label: string;
  /** Agenda (horários) ou Pedidos (itens e entrega). */
  flow: "agenda" | "pedidos";
  defaultAccent: string;
  /** Dias sem voltar para considerar o cliente sumido. */
  absentDays: number;
};

export const SEGMENT_INFO: Record<Segment, SegmentInfo> = {
  barbearia: { label: "Barbearia", flow: "agenda", defaultAccent: "#b45309", absentDays: 30 },
  salao: { label: "Salão de beleza", flow: "agenda", defaultAccent: "#be185d", absentDays: 40 },
  assados: { label: "Assados e marmitas", flow: "pedidos", defaultAccent: "#c2410c", absentDays: 15 },
};

export const SEGMENT_OPTIONS = (Object.keys(SEGMENT_INFO) as Segment[]).map((value) => ({
  value,
  label: SEGMENT_INFO[value].label,
}));
