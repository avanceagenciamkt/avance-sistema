/** Utilitários de cor para aplicar a cor da loja com contraste garantido (WCAG 2.1). */

const HEX = /^#([0-9a-f]{6})$/i;

export function isHexColor(v: string): boolean {
  return HEX.test(v);
}

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

export function contrast(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

function mix(hex: string, target: string, amount: number): string {
  const a = parseInt(hex.slice(1), 16);
  const b = parseInt(target.slice(1), 16);
  const ch = (shift: number) =>
    Math.round(((a >> shift) & 255) * (1 - amount) + ((b >> shift) & 255) * amount);
  return "#" + [16, 8, 0].map((s) => ch(s).toString(16).padStart(2, "0")).join("");
}

/**
 * Escurece a cor até ter contraste mínimo de 4,5:1 com branco, para servir de
 * fundo de botão com texto branco e de texto sobre fundo claro.
 */
export function accessibleAccent(hex: string): string {
  if (!isHexColor(hex)) return "#c2410c";
  let c = hex.toLowerCase();
  for (let i = 0; i < 20 && contrast(c, "#ffffff") < 4.5; i++) c = mix(c, "#000000", 0.08);
  return c;
}

/** Variáveis CSS da cor de destaque da loja. */
export function accentVars(hex: string): Record<string, string> {
  const accent = accessibleAccent(hex);
  return {
    "--accent": accent,
    "--accent-hover": mix(accent, "#000000", 0.18),
    "--accent-soft": mix(accent, "#ffffff", 0.9),
    "--on-accent": "#ffffff",
  };
}
