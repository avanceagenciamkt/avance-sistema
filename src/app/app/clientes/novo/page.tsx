import type { Metadata } from "next";
import { requireStore } from "@/server/auth/session";
import { Card, PageHeader } from "@/ui/surface";
import { CustomerForm } from "../customer-form";

export const metadata: Metadata = { title: "Novo cliente" };

export default async function NewCustomerPage() {
  await requireStore("customers.edit");
  return (
    <div className="max-w-2xl">
      <PageHeader back={{ href: "/app/clientes", label: "Clientes" }} title="Novo cliente" />
      <Card>
        <CustomerForm cancelHref="/app/clientes" />
      </Card>
    </div>
  );
}
