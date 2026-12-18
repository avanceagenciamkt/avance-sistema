/* Sem imports: usado pelo catálogo e pelo módulo da agência. */

export type StepTemplate = { name: string; days: number };

/** Processos básicos de cada serviço. O dono ajusta em Ajustes; cada projeto pode mudar os seus. */
export const AGENCY_TEMPLATES: Array<{ name: string; priceCents: number; steps: StepTemplate[] }> = [
  {
    name: "Reel",
    priceCents: 25000,
    steps: [
      { name: "Roteiro", days: 1 },
      { name: "Gravação", days: 1 },
      { name: "Edição", days: 2 },
      { name: "Aprovação do cliente", days: 2 },
      { name: "Publicação", days: 1 },
    ],
  },
  {
    name: "Post carrossel",
    priceCents: 15000,
    steps: [
      { name: "Copy", days: 1 },
      { name: "Design", days: 2 },
      { name: "Aprovação do cliente", days: 2 },
      { name: "Publicação", days: 1 },
    ],
  },
  {
    name: "Post estático",
    priceCents: 9000,
    steps: [
      { name: "Copy", days: 1 },
      { name: "Design", days: 1 },
      { name: "Aprovação do cliente", days: 2 },
      { name: "Publicação", days: 1 },
    ],
  },
  {
    name: "Gestão de tráfego (mês)",
    priceCents: 90000,
    steps: [
      { name: "Planejamento da campanha", days: 2 },
      { name: "Criação dos anúncios", days: 2 },
      { name: "Aprovação do cliente", days: 1 },
      { name: "Subir campanhas", days: 1 },
      { name: "Relatório do mês", days: 1 },
    ],
  },
  {
    name: "Identidade visual",
    priceCents: 180000,
    steps: [
      { name: "Briefing", days: 2 },
      { name: "Pesquisa e referências", days: 3 },
      { name: "Criação", days: 7 },
      { name: "Apresentação ao cliente", days: 1 },
      { name: "Ajustes", days: 3 },
      { name: "Entrega dos arquivos", days: 1 },
    ],
  },
  {
    name: "Ensaio fotográfico",
    priceCents: 60000,
    steps: [
      { name: "Planejamento", days: 1 },
      { name: "Captação", days: 1 },
      { name: "Tratamento", days: 3 },
      { name: "Entrega", days: 1 },
    ],
  },
];

