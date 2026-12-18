/** Reduz uma imagem no próprio navegador, para não pesar no banco, na internet do cliente nem na tela. */
export async function shrinkImage(
  file: File,
  opts: { maxSize: number; quality: number; /** Foto: sem fundo transparente e, sem WebP, vira JPEG. */ photo?: boolean },
): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, opts.maxSize / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  if (opts.photo) {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
  }
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  // WebP mantém o fundo transparente e é leve. Navegadores sem WebP (iPhone) devolvem PNG.
  const webp = canvas.toDataURL("image/webp", opts.quality);
  return opts.photo && !webp.startsWith("data:image/webp") ? canvas.toDataURL("image/jpeg", opts.quality) : webp;
}
