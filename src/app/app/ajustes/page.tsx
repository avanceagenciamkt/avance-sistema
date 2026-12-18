import type { Metadata } from "next";
import { centsToInput } from "@/lib/money";
import { SEGMENT_INFO } from "@/lib/segments";
import { requireStore } from "@/server/auth/session";
import { listServices } from "@/server/catalog";
import { db } from "@/server/db";
import { LinkButton } from "@/ui/button";
import { Card, CardHeader, PageHeader } from "@/ui/surface";
import { AppearanceForm } from "./appearance-form";
import { LoyaltyForm, ProfessionalRow, ServiceRow } from "./forms";
import { listProfessionals } from "@/server/team";

export const metadata: Metadata = { title: "Ajustes" };

export default async function SettingsPage() {
  const { store } = await requireStore("settings.edit");
  const [services, team] = await Promise.all([
    listServices(db, store.id, { includeInactive: true }),
    listProfessionals(db, store.id, { includeInactive: true }),
  ]);
  const agenda = SEGMENT_INFO[store.segment].flow === "agenda";

  return (
    <>
      <PageHeader back={{ href: "/app/mais", label: "Mais", mobileOnly: true }} title="Ajustes" description={store.name} />
      <div className="flex flex-col gap-6">
        <Card>
          <CardHeader
            title="Aparência"
            description="A cor dos botões e destaques e a logo que aparece no menu. O resto do sistema não muda."
          />
          <AppearanceForm storeName={store.name} accentColor={store.accentColor} logo={store.logo} />
        </Card>
        <Card>
          <CardHeader
            title="Cartão fidelidade"
            description="Um carimbo por atendimento. Ao completar, o cliente ganha o brinde."
          />
          <LoyaltyForm enabled={store.loyaltyEnabled} total={store.loyaltyTotal} reward={store.loyaltyReward} />
        </Card>

        {agenda ? (
          <Card>
            <CardHeader
              title="Profissionais"
              description="Quem atende. Cada um vira uma coluna na Agenda e não precisa ter login. A comissão é calculada em Finanças."
            />
            <div className="flex flex-col gap-3">
              {team.map((p) => (
                <ProfessionalRow key={p.id} initial={{ id: p.id, name: p.name, active: p.active, commissionPercent: p.commissionPercent }} />
              ))}
              {team.length === 0 ? (
                <p className="text-sm text-text-2">
                  Sem profissionais cadastrados, a Agenda funciona com uma coluna só.
                </p>
              ) : null}
              <div className="mt-2 border-t border-border pt-4">
                <p className="mb-3 text-sm font-medium">Adicionar profissional</p>
                <ProfessionalRow />
              </div>
            </div>
          </Card>
        ) : null}

        <Card>
          <CardHeader
            title={agenda ? "Serviços e preços" : "Produtos e preços"}
            description="Mudar um preço não altera vendas já feitas. Itens desativados somem do Balcão, mas continuam no histórico."
          />
          <div className="flex flex-col gap-3">
            {services.map((s) => (
              <ServiceRow
                key={s.id}
                showDuration={agenda}
                initial={{
                  id: s.id,
                  name: s.name,
                  price: centsToInput(s.priceCents),
                  durationMin: s.durationMin ? String(s.durationMin) : "",
                  active: s.active,
                }}
              />
            ))}
            <div className="mt-2 border-t border-border pt-4">
              <p className="mb-3 text-sm font-medium">Adicionar novo</p>
              <ServiceRow showDuration={agenda} />
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Dados do app antigo"
            description="Traga clientes, carimbos, vendas, agenda, pedidos, despesas e caixas do app Cartão Fidelidade. Só funciona numa loja ainda sem movimento."
          />
          <LinkButton href="/app/ajustes/importar" variant="secondary">
            Importar backup
          </LinkButton>
        </Card>
      </div>
    </>
  );
}
