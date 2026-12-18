import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_HOURS, weekdayOf } from "@/lib/booking";
import { addDays, localDay } from "@/lib/dates";
import type { Db } from "@/server/db/client";
import { memberships, productPhotos, pushSubscriptions, services, session } from "@/server/db/schema";
import type { Actor } from "@/server/errors";
import { cancelOnlineOrder, createOnlineOrder, findOrderStore, orderMenu, saveOrderSettings } from "@/server/online-orders";
import { getPhoto, photoIds, setProductPhoto } from "@/server/photos";
import { notifyDevice, notifyStore, orderMessage, pushKeys, removeSubscription, saveSubscription, type PushMessage } from "@/server/push";
import { createStoreForUser } from "@/server/stores";
import { createUser, testDb } from "./helpers";

const JPEG = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...new Array(40).fill(7)]).toString("base64")}`;
const keys = { p256dh: "B".repeat(87), auth: "a".repeat(22) };
const fcm = (id: string) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${id}`, keys });
const msg: PushMessage = { title: "t", body: "b", url: "/app", tag: "x" };

describe("fotos e avisos", () => {
  let db: Db;
  let owner: Actor;
  let other: Actor;
  let frango: string;

  const login = async (userId: string, days = 30) => {
    const id = crypto.randomUUID();
    await db.insert(session).values({ id, userId, token: id, expiresAt: new Date(Date.now() + days * 86_400_000) });
    return { userId, sessionId: id };
  };
  const notify = async (storeId = owner.storeId, fail?: number) => {
    const got: string[] = [];
    const n = await notifyStore(db, storeId, "orders.edit", msg, async (t) => {
      if (fail) throw Object.assign(new Error("x"), { statusCode: fail });
      got.push(t.endpoint.split("/").pop()!);
    });
    expect(n).toBe(got.length);
    return got.sort();
  };

  beforeAll(async () => {
    process.env.BETTER_AUTH_SECRET ??= "segredo-so-para-os-testes-automaticos";
    db = await testDb();
    const [u, v] = [await createUser(db, "Dona"), await createUser(db, "Outro")];
    const s = await createStoreForUser(db, u.id, { storeName: "Brasa", segment: "assados" });
    const s2 = await createStoreForUser(db, v.id, { storeName: "Vizinho", segment: "assados" });
    owner = { storeId: s.id, userId: u.id, role: "owner" };
    other = { storeId: s2.id, userId: v.id, role: "owner" };
    const list = await db.select().from(services).where(eq(services.storeId, s.id));
    frango = list.find((x) => x.name === "Frango assado")!.id;
  });

  it("foto: só o dono da loja, só imagem de verdade, e cada troca muda o endereço", async () => {
    await expect(setProductPhoto(db, { ...owner, role: "staff" }, frango, JPEG)).rejects.toThrow();
    await expect(setProductPhoto(db, other, frango, JPEG)).rejects.toThrow(/não encontrado/);
    await expect(setProductPhoto(db, owner, frango, "data:image/svg+xml;base64,PHN2Zz4=")).rejects.toThrow(/JPG/);
    await expect(setProductPhoto(db, owner, frango, `data:image/jpeg;base64,${btoa("<script>alert(1)</script>")}`)).rejects.toThrow(/JPG/);
    await expect(setProductPhoto(db, owner, frango, JPEG + "A".repeat(500_000))).rejects.toThrow(/grande/);

    const a = await setProductPhoto(db, owner, frango, JPEG);
    const b = await setProductPhoto(db, owner, frango, JPEG);
    expect(b).not.toBe(a);
    expect(await getPhoto(db, a!)).toBeNull();
    expect((await getPhoto(db, b!))?.type).toBe("image/jpeg");
    expect((await photoIds(db, owner.storeId)).get(frango)).toBe(b);
    expect((await orderMenu(db, owner.storeId)).find((p) => p.id === frango)?.photoId).toBe(b);
    expect((await orderMenu(db, owner.storeId)).length).toBe(4);
    await setProductPhoto(db, owner, frango, null);
    expect(await db.select().from(productPhotos)).toEqual([]);
  });

  it("chaves dos avisos são estáveis e no formato certo", () => {
    expect(pushKeys()).toEqual(pushKeys());
    expect(Buffer.from(pushKeys().publicKey, "base64url")).toHaveLength(65);
    expect(Buffer.from(pushKeys().privateKey, "base64url")).toHaveLength(32);
  });

  it("só aceita os serviços de aviso dos navegadores", async () => {
    const who = await login(owner.userId);
    for (const endpoint of [
      "http://fcm.googleapis.com/x",
      "https://localhost/x",
      "https://169.254.169.254/latest",
      "https://fcm.googleapis.com.evil.com/x",
      "https://evilpush.apple.com.br/x",
      "https://fcm.googleapis.com:8443/x",
    ]) {
      await expect(saveSubscription(db, who, { endpoint, keys })).rejects.toThrow(/compatível/);
    }
    await saveSubscription(db, who, { endpoint: "https://web.push.apple.com/abc", keys });
    await saveSubscription(db, who, { endpoint: "https://wns2-bn3p.notify.windows.com/w/?token=abc", keys });
    await db.delete(pushSubscriptions);
  });

  it("avisa só a equipe da loja, em aparelhos conectados", async () => {
    const pc = await login(owner.userId);
    await saveSubscription(db, pc, fcm("pc"));
    await saveSubscription(db, await login(owner.userId), fcm("celular"));
    await saveSubscription(db, await login(owner.userId, -1), fcm("vencido"));
    await saveSubscription(db, await login(other.userId), fcm("vizinho"));
    const staff = await createUser(db, "Atendente");
    await db.insert(memberships).values({ storeId: owner.storeId, userId: staff.id, role: "staff" });
    await saveSubscription(db, await login(staff.id), fcm("atendente"));
    expect(await notify()).toEqual(["atendente", "celular", "pc"]);
    expect(await notify(other.storeId)).toEqual(["vizinho"]);

    // Perdeu o acesso à loja; saiu da conta em um aparelho.
    await db.delete(memberships).where(eq(memberships.userId, staff.id));
    await db.delete(session).where(eq(session.id, pc.sessionId));
    expect(await notify()).toEqual(["celular"]);

    // Outra pessoa entrou no mesmo aparelho: passa a ser dela.
    await saveSubscription(db, await login(other.userId), fcm("celular"));
    expect(await notify()).toEqual([]);
    expect(await notify(other.storeId)).toEqual(["celular", "vizinho"]);
  });

  it("falha passageira mantém o aparelho; aparelho que não existe mais é esquecido", async () => {
    expect(await notify(other.storeId, 500)).toEqual([]);
    expect(await notify(other.storeId)).toHaveLength(2);
    await notify(other.storeId, 410);
    expect(await notify(other.storeId)).toEqual([]);
  });

  it("teste e desligar valem só para o próprio aparelho", async () => {
    await saveSubscription(db, await login(owner.userId), fcm("meu"));
    const ok = async () => {};
    const url = fcm("meu").endpoint;
    expect(await notifyDevice(db, other.userId, url, msg, ok)).toBe(0);
    await removeSubscription(db, other.userId, url);
    expect(await notifyDevice(db, owner.userId, url, msg, ok)).toBe(1);
    await removeSubscription(db, owner.userId, url);
    expect(await notifyDevice(db, owner.userId, url, msg, ok)).toBe(0);
  });

  it("o aviso do pedido traz cliente, itens e valor, e muda quando o cliente cancela", async () => {
    let day = addDays(localDay(), 1);
    while (weekdayOf(day) === 0) day = addDays(day, 1);
    await saveOrderSettings(db, owner, {
      enabled: true, slug: "brasa", hours: DEFAULT_HOURS, slotMin: 30, minNoticeMin: 0, maxDays: 7, autoConfirm: false,
      contactPhone: "", pickup: true, delivery: true, deliveryFee: "", deliveryArea: "Até 5 km do nosso endereço", minOrder: "",
      maxPerSlot: null, products: [{ id: frango, online: true, description: "" }],
    });
    const store = (await findOrderStore(db, "brasa"))!;
    const { id, token } = await createOnlineOrder(
      db,
      store,
      { items: [{ serviceId: frango, quantity: 2 }], expectedTotalCents: 11000, fulfillment: "pickup", day, time: "11:00", name: "ana", phone: "11977770001" },
      { ip: null },
    );
    const m = await orderMessage(db, id);
    expect(m.title).toBe("Novo pedido · Brasa");
    expect(m.body.replace(/\s/g, " ")).toContain("Ana · R$ 110,00 2× Frango assado Retirada");
    expect(m.url).toBe(`/app/abrir?loja=${owner.storeId}&ir=pedidos&dia=${day}`);
    expect(await cancelOnlineOrder(db, store.id, token)).toBe(id);
    expect((await orderMessage(db, id)).title).toBe("Pedido cancelado · Brasa");
  });
});
