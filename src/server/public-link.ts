import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { isValidPhone, normalizePhone } from "@/lib/phone";
import { searchKey, titleCaseName } from "@/lib/text";
import type { Db } from "@/server/db/client";
import { customers, rateLimit } from "@/server/db/schema";

/* Comum às páginas públicas da loja (agendamento e pedidos online), usadas sem login. */

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export const hash = (v: string) => createHash("sha256").update(v).digest("hex");
export const newToken = () => randomBytes(24).toString("base64url");

/** Endereço de quem está usando a página, para o limite de tentativas. */
export function clientIp(h: { get(name: string): string | null }) {
  return h.get("x-nf-client-connection-ip") ?? h.get("x-forwarded-for")?.split(",")[0].trim() ?? null;
}

/** O que o cliente informa sobre si. */
export const contactFields = {
  name: z.string().trim().min(2, "Informe o seu nome.").max(80, "Use no máximo 80 letras no nome."),
  phone: z
    .string()
    .transform((v) => normalizePhone(v) ?? "")
    .refine(isValidPhone, "Informe o WhatsApp com DDD, ex.: (11) 98765-4321."),
  notes: z
    .string()
    .optional()
    .transform((v) => v?.trim() || null)
    .refine((v) => v === null || v.length <= 200, "Use no máximo 200 letras na observação."),
};

/** Conta tentativas por chave numa janela de tempo. Guardado no banco para valer em todos os servidores. */
export async function hitLimit(db: Db, key: string, max: number, windowMs: number, now: Date) {
  const t = now.getTime();
  const expired = sql`${rateLimit.lastRequest} < ${t - windowMs}`;
  const [row] = await db
    .insert(rateLimit)
    .values({ id: crypto.randomUUID(), key, count: 1, lastRequest: t })
    .onConflictDoUpdate({
      target: rateLimit.key,
      set: {
        count: sql`case when ${expired} then 1 else ${rateLimit.count} + 1 end`,
        lastRequest: sql`case when ${expired} then ${t} else ${rateLimit.lastRequest} end`,
      },
    })
    .returning({ count: rateLimit.count });
  return row.count > max;
}

/**
 * Cliente do telefone informado, criado se for novo. O cadastro da loja não muda pelo link:
 * se o nome for outro, a diferença volta em `note` para a equipe conferir.
 */
export async function customerFromLink(tx: Tx, storeId: string, data: { name: string; phone: string }) {
  const name = titleCaseName(data.name);
  const samePhone = and(eq(customers.storeId, storeId), eq(customers.phone, data.phone), isNull(customers.deletedAt));
  let [customer] = await tx.select({ id: customers.id, name: customers.name }).from(customers).where(samePhone);
  if (!customer) {
    // Se a equipe cadastrar o mesmo telefone neste instante, aproveita o cadastro dela.
    await tx.insert(customers).values({ storeId, name, searchName: searchKey(name), phone: data.phone }).onConflictDoNothing();
    [customer] = await tx.select({ id: customers.id, name: customers.name }).from(customers).where(samePhone);
  }
  return { customer, note: searchKey(customer.name) === searchKey(name) ? null : `Nome informado no link: ${name}` };
}
