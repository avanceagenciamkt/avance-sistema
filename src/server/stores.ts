import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { SEGMENT_INFO } from "@/lib/segments";
import { audit } from "@/server/audit";
import type { Db } from "@/server/db/client";
import { assertCan, RuleError, type Actor } from "@/server/errors";
import { DEFAULT_SERVICES } from "@/server/catalog";
import { seedAgencySteps } from "@/server/agency";
import { memberships, SEGMENTS, services, stores } from "@/server/db/schema";

export const newStoreSchema = z.object({
  storeName: z
    .string()
    .trim()
    .min(2, "Informe o nome da loja.")
    .max(60, "Use no máximo 60 caracteres."),
  segment: z.enum(SEGMENTS, { error: "Escolha o tipo de negócio." }),
});

export type NewStore = z.infer<typeof newStoreSchema>;

/**
 * Tipos fechados (agência) só para os e-mails liberados na variável AGENCIA_EMAILS (separados por vírgula).
 */
export function canCreateSegment(email: string, segment: (typeof SEGMENTS)[number]): boolean {
  if (SEGMENT_INFO[segment].public) return true;
  const allowed = (process.env.AGENCIA_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return allowed.includes(email.trim().toLowerCase());
}

/** Cria a loja e torna o usuário dono dela, numa única transação, com registro de auditoria. */
export async function createStoreForUser(db: Db, userId: string, input: NewStore) {
  return db.transaction(async (tx) => {
    const [store] = await tx
      .insert(stores)
      .values({
        name: input.storeName,
        segment: input.segment,
        accentColor: SEGMENT_INFO[input.segment].defaultAccent,
        // Agência não usa cartão fidelidade.
        loyaltyEnabled: input.segment !== "agencia",
      })
      .returning();
    await tx.insert(memberships).values({ storeId: store.id, userId, role: "owner" });
    const created = await tx
      .insert(services)
      .values(DEFAULT_SERVICES[input.segment].map((s, i) => ({ ...s, storeId: store.id, sortOrder: i + 1 })))
      .returning({ id: services.id, name: services.name });
    if (input.segment === "agencia") await seedAgencySteps(tx, store.id, created);
    await audit(tx, {
      storeId: store.id,
      userId,
      action: "store.create",
      entity: "store",
      entityId: store.id,
      data: { name: store.name, segment: store.segment },
    });
    return store;
  });
}

/** Tamanho máximo da logo já convertida em texto (data URL). A tela reduz para 256 px antes de enviar. */
export const LOGO_MAX_CHARS = 200_000;

const LOGO_PREFIX = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

/** Confere se o conteúdo é mesmo PNG, JPEG ou WebP (não só o que o nome diz). SVG fica de fora: pode levar script. */
export function isValidLogo(dataUrl: string): boolean {
  if (dataUrl.length > LOGO_MAX_CHARS) return false;
  const m = LOGO_PREFIX.exec(dataUrl);
  if (!m) return false;
  const head = Buffer.from(m[2].slice(0, 24), "base64");
  const hex = head.toString("hex");
  if (m[1] === "png") return hex.startsWith("89504e470d0a1a0a");
  if (m[1] === "jpeg") return hex.startsWith("ffd8ff");
  return head.subarray(0, 4).toString("latin1") === "RIFF" && head.subarray(8, 12).toString("latin1") === "WEBP";
}

export const appearanceSchema = z.object({
  accentColor: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, "Escolha uma cor válida."),
  /** undefined: mantém a logo atual; null: remove; texto: nova logo. */
  logo: z
    .string()
    .refine(isValidLogo, "Use uma imagem PNG, JPG ou WebP. Tente uma imagem menor.")
    .nullable()
    .optional(),
});

/** Cor e logo da loja. Só o dono altera. */
export async function updateAppearance(db: Db, actor: Actor, input: z.input<typeof appearanceSchema>) {
  assertCan(actor, "settings.edit");
  const r = appearanceSchema.safeParse(input);
  if (!r.success) throw new RuleError(r.error.issues[0].message);
  const set: Partial<typeof stores.$inferInsert> = { accentColor: r.data.accentColor.toLowerCase() };
  if (r.data.logo !== undefined) set.logo = r.data.logo;
  return db.transaction(async (tx) => {
    const [row] = await tx.update(stores).set(set).where(eq(stores.id, actor.storeId)).returning();
    await audit(tx, {
      storeId: actor.storeId,
      userId: actor.userId,
      action: "store.appearance",
      entity: "store",
      entityId: actor.storeId,
      data: {
        accentColor: set.accentColor,
        logo: r.data.logo === undefined ? "mantida" : r.data.logo === null ? "removida" : "nova",
      },
    });
    return row;
  });
}