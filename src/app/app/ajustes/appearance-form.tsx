"use client";

import { Check, ImagePlus, Trash2 } from "lucide-react";
import { useActionState, useEffect, useRef, useState, type CSSProperties } from "react";
import { saveAppearanceAction } from "@/app/actions/ajustes";
import { cn } from "@/lib/cn";
import { accentVars, accessibleAccent } from "@/lib/color";
import { Button } from "@/ui/button";
import { StoreBadge } from "@/ui/store-badge";
import { Alert } from "@/ui/surface";

const PRESETS = [
  { name: "Laranja", hex: "#c2410c" },
  { name: "Âmbar", hex: "#b45309" },
  { name: "Vermelho", hex: "#b91c1c" },
  { name: "Rosa", hex: "#be185d" },
  { name: "Roxo", hex: "#7c3aed" },
  { name: "Azul", hex: "#1d4ed8" },
  { name: "Petróleo", hex: "#0f766e" },
  { name: "Verde", hex: "#15803d" },
  { name: "Grafite", hex: "#3f3f46" },
];

const LOGO_SIZE = 256;
const LOGO_MAX_CHARS = 200_000;

/** Reduz a imagem no próprio navegador (até 256 px) para não pesar no banco nem na tela. */
async function shrinkImage(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, LOGO_SIZE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  // WebP mantém o fundo transparente e é leve; navegadores sem WebP devolvem PNG.
  return canvas.toDataURL("image/webp", 0.9);
}

export function AppearanceForm({
  storeName,
  accentColor,
  logo,
}: {
  storeName: string;
  accentColor: string;
  logo: string | null;
}) {
  const [state, action, pending] = useActionState(saveAppearanceAction, undefined);
  const [color, setColor] = useState(accentColor.toLowerCase());
  const [newLogo, setNewLogo] = useState<string | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const lastSaved = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (state?.saved && state.saved !== lastSaved.current) {
      lastSaved.current = state.saved;
      setSaved(true);
      setNewLogo(null);
      setRemoveLogo(false);
      const t = setTimeout(() => setSaved(false), 2500);
      return () => clearTimeout(t);
    }
  }, [state]);

  const shownLogo = removeLogo ? null : (newLogo ?? logo);
  const applied = accessibleAccent(color);
  const darkened = applied !== color;
  const logoMode = newLogo ? "set" : removeLogo ? "remove" : "keep";

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setLogoError(null);
    if (!file.type.startsWith("image/") || file.type === "image/svg+xml") {
      setLogoError("Use uma imagem PNG, JPG ou WebP.");
      return;
    }
    try {
      const url = await shrinkImage(file);
      if (url.length > LOGO_MAX_CHARS) {
        setLogoError("A imagem ficou grande demais. Tente uma versão mais simples da logo.");
        return;
      }
      setNewLogo(url);
      setRemoveLogo(false);
    } catch {
      setLogoError("Não foi possível ler essa imagem. Tente outro arquivo.");
    }
  }

  return (
    <form action={action} className="flex flex-col gap-6">
      <input type="hidden" name="accentColor" value={color} />
      <input type="hidden" name="logoMode" value={logoMode} />
      {newLogo ? <input type="hidden" name="logo" value={newLogo} /> : null}
      {state?.error ? <Alert tone="danger">{state.error}</Alert> : null}

      <fieldset>
        <legend className="mb-3 text-sm font-medium">Cor do sistema</legend>
        <div className="flex flex-wrap items-center gap-2.5">
          {PRESETS.map((p) => {
            const selected = color === p.hex;
            return (
              <label key={p.hex} className="relative cursor-pointer" title={p.name}>
                <input
                  type="radio"
                  name="preset"
                  value={p.hex}
                  checked={selected}
                  onChange={() => setColor(p.hex)}
                  className="peer sr-only"
                />
                <span className="sr-only">{p.name}</span>
                <span
                  aria-hidden
                  style={{ background: p.hex }}
                  className="grid size-10 place-items-center rounded-full ring-offset-2 ring-offset-surface peer-focus-visible:ring-2 peer-focus-visible:ring-focus peer-checked:ring-2 peer-checked:ring-text"
                >
                  {selected ? <Check className="size-5 text-white" strokeWidth={2.5} /> : null}
                </span>
              </label>
            );
          })}
          <label className="flex h-10 cursor-pointer items-center gap-2 rounded-full border border-border-strong px-3 text-sm text-text-2 hover:bg-surface-2">
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value.toLowerCase())}
              className="size-6 cursor-pointer rounded-full border-0 bg-transparent p-0"
            />
            Outra cor
          </label>
        </div>
        {darkened ? (
          <p className="mt-3 text-sm text-text-2">
            Essa cor é clara demais para texto branco. O sistema usa um tom um pouco mais escuro dela para os botões
            continuarem legíveis.
          </p>
        ) : null}
      </fieldset>

      <div>
        <p className="mb-3 text-sm font-medium">Logo da loja</p>
        <div className="flex flex-wrap items-center gap-3">
          <StoreBadge name={storeName} logo={shownLogo} className="size-16 text-2xl" />
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={onFile}
            className="sr-only"
            tabIndex={-1}
          />
          <Button type="button" variant="secondary" onClick={() => fileRef.current?.click()}>
            <ImagePlus aria-hidden className="size-4" />
            {shownLogo ? "Trocar logo" : "Enviar logo"}
          </Button>
          {shownLogo ? (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setNewLogo(null);
                setRemoveLogo(Boolean(logo));
              }}
            >
              <Trash2 aria-hidden className="size-4" />
              Remover
            </Button>
          ) : null}
        </div>
        <p className="mt-2 text-sm text-text-2">
          PNG, JPG ou WebP, de preferência quadrada e com fundo transparente. Sem logo, aparece a inicial do nome.
        </p>
        {logoError ? (
          <div className="mt-3">
            <Alert tone="danger">{logoError}</Alert>
          </div>
        ) : null}
      </div>

      <div>
        <p className="mb-3 text-sm font-medium">Prévia</p>
        <div
          style={accentVars(color) as CSSProperties}
          className="flex flex-wrap items-center gap-4 rounded-lg border border-border bg-bg p-4"
        >
          <div className="flex items-center gap-3">
            <StoreBadge name={storeName} logo={shownLogo} />
            <span className="font-semibold">{storeName}</span>
          </div>
          <span className="inline-flex h-10 items-center rounded-md bg-accent px-4 text-[15px] font-medium text-on-accent">
            Nova venda
          </span>
          <span className="inline-flex h-10 items-center rounded-md bg-accent-soft px-3 text-[15px] font-medium text-accent">
            Início
          </span>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : "Salvar aparência"}
        </Button>
        <span role="status" className={cn("inline-flex items-center gap-1 text-sm text-success", !saved && "invisible")}>
          <Check aria-hidden className="size-4" /> Salvo
        </span>
      </div>
    </form>
  );
}
