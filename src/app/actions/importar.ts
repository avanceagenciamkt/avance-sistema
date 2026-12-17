"use server";

import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/actor";
import { db } from "@/server/db";
import { userMessage } from "@/server/errors";
import { importBackup, previewImport, type ImportSummary } from "@/server/import";

type Result = { ok: true; summary: ImportSummary } | { ok: false; error: string };

export async function previewImportAction(raw: string): Promise<Result> {
  const { actor } = await requireActor("settings.edit");
  try {
    return { ok: true, summary: await previewImport(db, actor, raw) };
  } catch (err) {
    return { ok: false, error: userMessage(err, "Não foi possível ler o backup agora. Tente de novo.") };
  }
}

export async function importBackupAction(raw: string): Promise<Result> {
  const { actor } = await requireActor("settings.edit");
  try {
    const summary = await importBackup(db, actor, raw);
    revalidatePath("/app", "layout");
    return { ok: true, summary };
  } catch (err) {
    return { ok: false, error: userMessage(err, "Não foi possível importar agora. Nada foi gravado; tente de novo.") };
  }
}
