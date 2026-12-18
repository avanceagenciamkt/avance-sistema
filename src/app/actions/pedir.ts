"use server";

import { headers } from "next/headers";
import { after } from "next/server";
import { db } from "@/server/db";
import { RuleError, userMessage } from "@/server/errors";
import { cancelOnlineOrder, createOnlineOrder, findOrderStore, orderTimes, type OnlineOrderInput } from "@/server/online-orders";
import { clientIp } from "@/server/public-link";
import { notifyStore, orderMessage } from "@/server/push";
import type { OpenDay } from "@/ui/day-time-picker";
import type { Result } from "./agencia";

/* Ações públicas: sem login. Tudo é conferido de novo no servidor, a partir do endereço da loja. */

async function openStore(slug: string) {
  const store = await findOrderStore(db, String(slug));
  if (!store) throw new RuleError("Os pedidos online desta loja não estão disponíveis agora. Fale com a loja.");
  return store;
}

/** Avisa a loja depois de responder ao cliente: ele não espera o envio, nem perde o pedido se ele falhar. */
function alertStore(storeId: string, orderId: string) {
  after(async () => {
    try {
      await notifyStore(db, storeId, "orders.edit", await orderMessage(db, orderId));
    } catch (err) {
      console.error("aviso de pedido", err);
    }
  });
}

export async function orderTimesAction(slug: string): Promise<Result<OpenDay[]>> {
  try {
    return { ok: true, data: await orderTimes(db, await openStore(slug)) };
  } catch (err) {
    return { ok: false, error: userMessage(err, "Não foi possível carregar os horários. Tente de novo.") };
  }
}

export async function placeOrderAction(slug: string, input: OnlineOrderInput): Promise<Result<{ token: string }>> {
  try {
    const store = await openStore(slug);
    const { id, token } = await createOnlineOrder(db, store, input, { ip: clientIp(await headers()) });
    alertStore(store.id, id);
    return { ok: true, data: { token } };
  } catch (err) {
    return { ok: false, error: userMessage(err, "Não foi possível enviar o pedido agora. Tente de novo.") };
  }
}

export async function cancelOrderAction(slug: string, token: string): Promise<Result> {
  try {
    const store = await openStore(slug);
    alertStore(store.id, await cancelOnlineOrder(db, store.id, String(token)));
    return { ok: true, data: null };
  } catch (err) {
    return { ok: false, error: userMessage(err, "Não foi possível cancelar agora. Tente de novo.") };
  }
}
