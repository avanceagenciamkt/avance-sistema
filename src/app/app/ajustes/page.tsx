import type { Metadata } from "next";
import { PLAN_LABEL } from "@/lib/billing";
import { formatDate } from "@/lib/dates";
import { centsToInput } from "@/lib/money";
import { SEGMENT_INFO } from "@/lib/segments";
import { requireStore } from "@/server/auth/session";
import { getBookingConfig } from "@/server/booking";
import { listServices } from "@/server/catalog";
import { db } from "@/server/db";
import { LinkButton } from "@/ui/button";
import { Card, CardHeader, PageHeader } from "@/ui/surface";
import { AppearanceForm } from "./appearance-form";
import { LoyaltyForm, ProfessionalRow, ServiceRow } from "./forms";
import { listProfessionals } from "@/server/team";
import { listServiceSteps } from "@/server/agency";
import { ServiceStepsEditor } from "./service-steps";
import { TeamAccess } from "./team-access";
import { listMembers } from "@/server/members";
import { storeSubscription } from "@/server/platform";
import { roleDescription, roleLabel } from "@/server/auth/permissions";
import { ROLES } from "@/server/db/schema";

export const metadata: Metadata = { title: "Ajustes" };

export default async function SettingsPage() {
  const { store, user } = await requireStore("settings.edit");
  const [services, team, access] = await Promise.all([
    listServices(db, store.id, { includeInactive: true }),
    listProfessionals(db, store.id, { includeInactive: true }),
    listMembers(db, store.id),
  ]);
  const flow = SEGMENT_INFO[store.segment].flow;
  const agenda = flow === "agenda";
  const agency = flow === "projetos";
  const booking = agency ? null : await getBookingConfig(db, store);
  const subscription = await storeSubscription(db, store.id);
  const templates = agency ? await listServiceSteps(db, store.id) : [];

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
        {subscription ? (
          <Card>
            <CardHeader
              title="Mensalidade do sistema"
              description={
                subscription.dueOn
                  ? `${PLAN_LABEL[subscription.plan]}, ${subscription.plan === "trial" ? "até" : "com vencimento em"} ${formatDate(subscription.dueOn)}.`
                  : "Sua loja usa o sistema sem mensalidade."
              }
            />
            <LinkButton href="/app/assinatura" variant="secondary">
              Ver mensalidade
            </LinkButton>
          </Card>
        ) : null}
        {booking ? (
          <Card>
            <CardHeader
              title={agenda ? "Agendamento online" : "Pedidos online"}
              description={
                agenda
                  ? booking.enabled
                    ? `No ar em /agendar/${booking.slug}. O cliente marca sozinho e cai na sua Agenda.`
                    : "Um link para o cliente marcar sozinho, sem ligar nem mandar mensagem. Está desligado."
                  : booking.enabled
                    ? `No ar em /pedir/${booking.slug}. O cliente pede sozinho e cai em Pedidos.`
                    : "Um link com o cardápio para o cliente pedir sozinho. Está desligado."
              }
            />
            <LinkButton href={agenda ? "/app/ajustes/agendamento" : "/app/ajustes/pedidos-online"} variant="secondary">
              {booking.enabled ? "Ver link e horários" : "Configurar"}
            </LinkButton>
          </Card>
        ) : null}

        <Card>
          <CardHeader
            title="Equipe e acessos"
            description="Quem entra no sistema, cada um no próprio aparelho. Convide pelo link (vale 7 dias, uma pessoa só) e escolha o que cada um vê."
          />
          <TeamAccess
            storeName={store.name}
            members={access.members.map((m) => ({
              id: m.id,
              name: m.name,
              email: m.email,
              role: m.role,
              professionalId: m.professionalId,
              isMe: m.userId === user.id,
            }))}
            invites={access.invites.map((i) => ({ id: i.id, label: i.label, role: i.role ?? "staff", expiresAt: formatDate(i.expiresAt) }))}
            professionals={team.filter((p) => p.active).map((p) => ({ id: p.id, name: p.name }))}
            roles={Object.fromEntries(ROLES.map((r) => [r, { label: roleLabel(r, agency), description: roleDescription(r, agency) }])) as Record<(typeof ROLES)[number], { label: string; description: string }>}
          />
        </Card>
        {agency ? null : (
        <Card>
          <CardHeader
            title="Cartão fidelidade"
            description="Um carimbo por atendimento. Ao completar, o cliente ganha o brinde."
          />
          <LoyaltyForm enabled={store.loyaltyEnabled} total={store.loyaltyTotal} reward={store.loyaltyReward} />
        </Card>
        )}

        {agenda || agency ? (
          <Card>
            <CardHeader
              title={agency ? "Profissionais e terceirizados" : "Profissionais"}
              description={
                agency
                  ? "Quem executa as etapas: equipe e freelancers. Não precisam ter login. O valor por etapa entregue vira repasse em Finanças."
                  : "Quem atende. Cada um vira uma coluna na Agenda e não precisa ter login. A comissão é calculada em Finanças."
              }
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
            title={agenda || agency ? "Serviços e preços" : "Produtos e preços"}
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

        {agency ? (
          <Card>
            <CardHeader
              title="Processo de cada serviço"
              description="As etapas que todo projeto novo recebe, com o prazo em dias, quem faz e quanto recebe. Em cada projeto dá para mudar, incluir ou tirar etapas."
            />
            <div className="flex flex-col divide-y divide-border">
              {services
                .filter((s) => s.active)
                .map((s) => (
                  <details key={s.id} className="group py-3 first:pt-0">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-medium">
                      {s.name}
                      <span className="text-sm font-normal text-text-2">
                        {templates.filter((t) => t.serviceId === s.id).length} etapas
                      </span>
                    </summary>
                    <div className="mt-3">
                      <ServiceStepsEditor
                        serviceId={s.id}
                        serviceName={s.name}
                        professionals={team.filter((p) => p.active).map((p) => ({ id: p.id, name: p.name }))}
                        initial={templates
                          .filter((t) => t.serviceId === s.id)
                          .map((t) => ({
                            name: t.name,
                            days: t.days,
                            professionalId: t.professionalId,
                            pay: t.payCents ? centsToInput(t.payCents) : "",
                          }))}
                      />
                    </div>
                  </details>
                ))}
            </div>
          </Card>
        ) : null}

        {agency ? null : (
        <Card>
          <CardHeader
            title="Dados do app antigo"
            description="Traga clientes, carimbos, vendas, agenda, pedidos, despesas e caixas do app Cartão Fidelidade. Só funciona numa loja ainda sem movimento."
          />
          <LinkButton href="/app/ajustes/importar" variant="secondary">
            Importar backup
          </LinkButton>
        </Card>
        )}
      </div>
    </>
  );
}
