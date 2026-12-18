import type { Segment } from "@/server/db/schema";

export type Flow = "agenda" | "pedidos" | "projetos";

type SegmentInfo = {
  label: string;
  /** Agenda (horários), Pedidos (itens e entrega) ou Projetos (agência: entregas com etapas). */
  flow: Flow;
  defaultAccent: string;
  /** Dias sem voltar para considerar o cliente sumido. */
  absentDays: number;
  /** Aparece no cadastro aberto. Os demais só são criados por quem estiver liberado (AGENCIA_EMAILS). */
  public: boolean;
};

export const SEGMENT_INFO: Record<Segment, SegmentInfo> = {
  barbearia: { label: "Barbearia", flow: "agenda", defaultAccent: "#b45309", absentDays: 30, public: true },
  salao: { label: "Salão de beleza", flow: "agenda", defaultAccent: "#be185d", absentDays: 40, public: true },
  assados: { label: "Assados e marmitas", flow: "pedidos", defaultAccent: "#c2410c", absentDays: 15, public: true },
  agencia: { label: "Agência de marketing", flow: "projetos", defaultAccent: "#7c3aed", absentDays: 60, public: false },
};

/** Tipos do cadastro aberto. */
export const SEGMENT_OPTIONS = (Object.keys(SEGMENT_INFO) as Segment[]).filter((s) => SEGMENT_INFO[s].public).map((value) => ({
  value,
  label: SEGMENT_INFO[value].label,
}));

/** Todos os tipos, para quem pode criar os fechados. */
export const ALL_SEGMENT_OPTIONS = (Object.keys(SEGMENT_INFO) as Segment[]).map((value) => ({
  value,
  label: SEGMENT_INFO[value].label,
}));