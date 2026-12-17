import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { can } from "@/server/auth/permissions";
import { requireStore } from "@/server/auth/session";
import { getCustomer } from "@/server/customers";
import { db } from "@/server/db";
import { Card, CardHeader, PageHeader } from "@/ui/surface";
import { CustomerForm } from "../../customer-form";
import { DeleteCustomer } from "./delete-customer";

export const metadata: Metadata = { title: "Editar cliente" };

export default async function EditCustomerPage({ params }: PageProps<"/app/clientes/[id]/editar">) {
  const { store, role } = await requireStore("customers.edit");
  const { id } = await params;
  const c = await getCustomer(db, store.id, id);
  if (!c) notFound();
  // Quem não vê o telefone completo não pode editá-lo (o formulário mostraria o número).
  const canPhone = can(role, "customers.viewPhone");

  return (
    <div className="max-w-2xl">
      <PageHeader back={{ href: `/app/clientes/${c.id}`, label: "Ficha do cliente" }} title="Editar cliente" description={c.name} />
      <Card>
        {canPhone ? (
          <CustomerForm cancelHref={`/app/clientes/${c.id}`} initial={c} />
        ) : (
          <p className="text-text-2">Peça ao dono ou gerente para alterar os dados deste cliente.</p>
        )}
      </Card>
      {can(role, "customers.delete") ? (
        <Card className="mt-6 border-danger/30">
          <CardHeader
            title="Excluir cliente"
            description="Apaga nome, telefone, aniversário e observações. As vendas continuam no faturamento, sem o nome. Não dá para desfazer."
          />
          <DeleteCustomer id={c.id} name={c.name} />
        </Card>
      ) : null}
    </div>
  );
}
