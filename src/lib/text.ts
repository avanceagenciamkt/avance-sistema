/** Minúsculas e sem acento: "Joélson" → "joelson". Usado na busca de clientes. */
export function searchKey(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** "joão da silva" → "João da Silva" (preposições ficam minúsculas). */
export function titleCaseName(s: string): string {
  const small = new Set(["da", "de", "do", "das", "dos", "e"]);
  return s
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((w, i) => {
      const lower = w.toLocaleLowerCase("pt-BR");
      if (i > 0 && small.has(lower)) return lower;
      return lower.charAt(0).toLocaleUpperCase("pt-BR") + lower.slice(1);
    })
    .join(" ");
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}
