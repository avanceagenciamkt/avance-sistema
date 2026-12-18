import type { Metadata } from "next";
import { SEGMENT_INFO } from "@/lib/segments";
import { roleLabel } from "@/server/auth/permissions";
import { requireStore } from "@/server/auth/session";
import { Card, CardHeader, PageHeader } from "@/ui/surface";
import { AlertSettings } from "../alerts";
import { EmailForm, NameForm, PasswordForm } from "./account-forms";

export const metadata: Metadata = { title: "Minha conta" };

export default async function AccountPage() {
  const { user, store, role } = await requireStore();
  const agency = SEGMENT_INFO[store.segment].flow === "projetos";
  return (
    <>
      <PageHeader
        back={{ href: "/app/mais", label: "Mais", mobileOnly: true }}
        title="Minha conta"
        description={`${roleLabel(role, agency)} em ${store.name}. Seus dados valem para todas as lojas em que você tem acesso.`}
      />
      <div className="flex max-w-2xl flex-col gap-6">
        {agency ? null : (
          <Card>
            <CardHeader
              title="Avisos neste aparelho"
              description="Notificação com som quando um cliente pedir, marcar ou cancelar pelo link. Ligue em cada celular e computador que deve avisar. Ao sair da conta, o aparelho para de receber."
            />
            <AlertSettings />
          </Card>
        )}
        <Card>
          <CardHeader title="Nome" />
          <NameForm name={user.name} />
        </Card>
        <Card>
          <CardHeader title="E-mail de acesso" description={`Hoje: ${user.email}. Depois de trocar, entre com o e-mail novo.`} />
          <EmailForm />
        </Card>
        <Card>
          <CardHeader title="Senha" description="Ao trocar, os outros aparelhos conectados saem da conta." />
          <PasswordForm />
        </Card>
      </div>
    </>
  );
}
