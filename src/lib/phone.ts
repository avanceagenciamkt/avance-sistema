/** Telefone brasileiro guardado só com dígitos e DDD: 11987654321. */

export function normalizePhone(input: string | null | undefined): string | null {
  let d = (input ?? "").replace(/\D/g, "");
  if (!d) return null;
  if (d.length > 11 && d.startsWith("55")) d = d.slice(2);
  if (d.length > 11 && d.startsWith("0")) d = d.replace(/^0+/, "");
  return d;
}

/** Válido: DDD + 8 dígitos (fixo) ou DDD + 9 começando com 9 (celular). */
export function isValidPhone(digits: string): boolean {
  return /^[1-9]{2}(9\d{8}|[2-8]\d{7})$/.test(digits);
}

export function formatPhone(digits: string | null | undefined): string {
  if (!digits) return "";
  if (digits.length === 11) return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return digits;
}

/** Link do WhatsApp com mensagem pronta. */
export function whatsappLink(digits: string, message?: string): string {
  const base = `https://wa.me/55${digits}`;
  return message ? `${base}?text=${encodeURIComponent(message)}` : base;
}
