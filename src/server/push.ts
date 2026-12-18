import "server-only";
import { createECDH, hkdfSync } from "node:crypto";
import { and, asc, eq, gt, inArray } from "drizzle-orm";
import { sendNotification } from "web-push";
import { z } from "zod";
import { formatDate, formatTime, localDay } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { PERMISSIONS, type Permission } from "@/server/auth/permissions";
import type { Db } from "@/server/db/client";
import { appointments, customers, memberships, orderItems, orders, pushSubscriptions, session, stores } from "@/server/db/schema";
import { RuleError } from "@/server/errors";

/* Avisos no aparelho (Web Push): chegam com o sistema fechado e tocam o som de notificação do aparelho. */

let cached: { publicKey: string; privateKey: string } | undefined;

/**
 * Par de chaves que identifica o sistema nos serviços de aviso. Sai do segredo do login, então não há
 * mais um segredo para guardar. Se aquele segredo mudar, cada aparelho se cadastra de novo ao abrir o sistema.
 */
export function pushKeys() {
  if (cached) return cached;
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("BETTER_AUTH_SECRET não configurado.");
  const privateKey = Buffer.from(hkdfSync("sha256", secret, "", "avance/web-push/v1", 32));
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(privateKey);
  cached = { publicKey: ecdh.getPublicKey().toString("base64url"), privateKey: privateKey.toString("base64url") };
  return cached;
}

/** Só os serviços de aviso dos navegadores: o servidor não chama um endereço qualquer que a tela mandar. */
const PUSH_HOSTS = /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;

const subscriptionSchema = z.object({
  endpoint: z
    .string()
    .max(1000)
    .refine((v) => {
      try {
        const u = new URL(v);
        return u.protocol === "https:" && !u.port && !u.username && PUSH_HOSTS.test(u.hostname);
      } catch {
        return false;
      }
    }),
  keys: z.object({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{80,100}=*$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{16,40}=*$/),
  }),
});

export type SubscriptionInput = z.input<typeof subscriptionSchema>;

/** Liga os avisos neste aparelho para a sessão atual. O mesmo aparelho com outra pessoa passa a ser dela. */
export async function saveSubscription(db: Db, who: { userId: string; sessionId: string }, input: unknown) {
  const r = subscriptionSchema.safeParse(input);
  if (!r.success) throw new RuleError("Este navegador não é compatível com os avisos.");
  const set = { ...who, p256dh: r.data.keys.p256dh, auth: r.data.keys.auth };
  await db
    .insert(pushSubscriptions)
    .values({ ...set, endpoint: r.data.endpoint })
    .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set });
}

export async function removeSubscription(db: Db, userId: string, endpoint: string) {
  await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)));
}

export type PushMessage = { title: string; body: string; url: string; tag: string };
type Target = typeof pushSubscriptions.$inferSelect;
type Sender = (target: Target, message: PushMessage) => Promise<void>;

const sendPush: Sender = async (t, message) => {
  await sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, JSON.stringify(message), {
    vapidDetails: { subject: process.env.URL?.startsWith("https://") ? process.env.URL : "https://avance-sistema.netlify.app", ...pushKeys() },
    // Aparelho desligado: o aviso ainda chega se ligar em até 4 horas.
    TTL: 4 * 3600,
    urgency: "high",
    timeout: 8000,
  });
};

/** Envia e esquece os aparelhos que não existem mais. Nunca lança erro: o pedido do cliente não depende disto. */
async function deliver(db: Db, targets: Target[], message: PushMessage, send: Sender) {
  const gone: string[] = [];
  let sent = 0;
  await Promise.all(
    targets.map(async (t) => {
      try {
        await send(t, message);
        sent++;
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) gone.push(t.id);
        else console.error("aviso não enviado", status ?? err);
      }
    }),
  );
  if (gone.length) await db.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, gone));
  return sent;
}

/** Avisa quem trabalha na loja, tem a permissão e ligou os avisos num aparelho ainda conectado. */
export async function notifyStore(db: Db, storeId: string, permission: Permission, message: PushMessage, send: Sender = sendPush) {
  const targets = await db
    .select({ target: pushSubscriptions })
    .from(pushSubscriptions)
    .innerJoin(session, and(eq(session.id, pushSubscriptions.sessionId), gt(session.expiresAt, new Date())))
    .innerJoin(memberships, eq(memberships.userId, pushSubscriptions.userId))
    .innerJoin(stores, and(eq(stores.id, memberships.storeId), eq(stores.status, "active")))
    .where(and(eq(memberships.storeId, storeId), inArray(memberships.role, [...PERMISSIONS[permission]])));
  return deliver(
    db,
    targets.map((t) => t.target),
    message,
    send,
  );
}

/** Aviso de teste, só para o aparelho de quem pediu. */
export async function notifyDevice(db: Db, userId: string, endpoint: string, message: PushMessage, send: Sender = sendPush) {
  const targets = await db
    .select()
    .from(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)));
  return deliver(db, targets, message, send);
}

const when = (d: Date) => {
  const day = localDay(d);
  return `${day === localDay() ? "hoje" : formatDate(day).slice(0, 5)} às ${formatTime(d)}`;
};
const openUrl = (storeId: string, page: "pedidos" | "agenda", at: Date) =>
  `/app/abrir?${new URLSearchParams({ loja: storeId, ir: page, dia: localDay(at) })}`;

export async function orderMessage(db: Db, orderId: string): Promise<PushMessage> {
  const [r] = await db
    .select({ o: orders, customer: customers.name, store: stores.name })
    .from(orders)
    .innerJoin(customers, eq(customers.id, orders.customerId))
    .innerJoin(stores, eq(stores.id, orders.storeId))
    .where(eq(orders.id, orderId));
  const items = await db
    .select({ d: orderItems.description, q: orderItems.quantity })
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId))
    .orderBy(asc(orderItems.position));
  const what = `${r.o.fulfillment === "delivery" ? "Entrega" : "Retirada"} ${when(r.o.scheduledFor)}`;
  return {
    title: r.o.status === "canceled" ? `Pedido cancelado · ${r.store}` : `Novo pedido · ${r.store}`,
    body: [`${r.customer} · ${formatBRL(r.o.totalCents)}`, items.map((i) => `${i.q}× ${i.d}`).join(", "), what].join("\n"),
    url: openUrl(r.o.storeId, "pedidos", r.o.scheduledFor),
    tag: `pedido-${orderId}`,
  };
}

export async function bookingMessage(db: Db, appointmentId: string): Promise<PushMessage> {
  const [r] = await db
    .select({ a: appointments, customer: customers.name, store: stores.name })
    .from(appointments)
    .innerJoin(customers, eq(customers.id, appointments.customerId))
    .innerJoin(stores, eq(stores.id, appointments.storeId))
    .where(eq(appointments.id, appointmentId));
  return {
    title: r.a.status === "canceled" ? `Horário cancelado · ${r.store}` : `Novo horário · ${r.store}`,
    body: `${r.customer}\n${r.a.serviceName}, ${when(r.a.startsAt)}${r.a.awaitingApproval ? "\nEsperando você aprovar" : ""}`,
    url: openUrl(r.a.storeId, "agenda", r.a.startsAt),
    tag: `horario-${appointmentId}`,
  };
}
