import "server-only";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/server/db/client";
import { productPhotos, services } from "@/server/db/schema";
import { assertCan, RuleError, type Actor } from "@/server/errors";

/* Fotos dos produtos. Ficam numa tabela própria para as listas de produtos não carregarem imagem à toa. */

/** Tamanho máximo da foto já convertida em texto. A tela reduz para 800 px antes de enviar (em geral, 40 a 120 mil). */
const MAX_CHARS = 450_000;

const SIGNATURE: Record<string, (b: Buffer) => boolean> = {
  "image/jpeg": (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  "image/webp": (b) => b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP",
};

/** Guarda, troca ou (null) remove a foto de um produto. Cada foto tem um código novo: o endereço antigo nunca muda de imagem. */
export async function setProductPhoto(db: Db, actor: Actor, serviceId: string, dataUrl: string | null) {
  assertCan(actor, "settings.edit");
  let photo: { type: string; data: string } | null = null;
  if (dataUrl !== null) {
    if (dataUrl.length > MAX_CHARS) throw new RuleError("A foto ficou grande demais. Tente outra.");
    const m = /^data:(image\/(?:jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
    if (!m || !SIGNATURE[m[1]](Buffer.from(m[2].slice(0, 32), "base64"))) throw new RuleError("Use uma foto JPG, PNG ou WebP.");
    photo = { type: m[1], data: m[2] };
  }
  return db.transaction(async (tx) => {
    const [s] = await tx
      .select({ id: services.id })
      .from(services)
      .where(and(eq(services.id, serviceId), eq(services.storeId, actor.storeId)))
      .for("update");
    if (!s) throw new RuleError("Produto não encontrado.");
    await tx.delete(productPhotos).where(eq(productPhotos.serviceId, serviceId));
    if (!photo) return null;
    const [row] = await tx
      .insert(productPhotos)
      .values({ ...photo, storeId: actor.storeId, serviceId })
      .returning({ id: productPhotos.id });
    return row.id;
  });
}

/** Código da foto de cada produto da loja. */
export async function photoIds(db: Pick<Db, "select">, storeId: string) {
  const rows = await db
    .select({ id: productPhotos.id, serviceId: productPhotos.serviceId })
    .from(productPhotos)
    .where(eq(productPhotos.storeId, storeId));
  return new Map(rows.map((r) => [r.serviceId, r.id]));
}

export async function getPhoto(db: Pick<Db, "select">, id: string) {
  if (!id || id.length > 60) return null;
  const [row] = await db.select({ type: productPhotos.type, data: productPhotos.data }).from(productPhotos).where(eq(productPhotos.id, id));
  return row ?? null;
}
