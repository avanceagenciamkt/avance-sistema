import { describe, expect, it } from "vitest";
import { dayRange, localDay } from "@/lib/dates";
import { formatBRL, parseBRL } from "@/lib/money";
import { formatPhone, isValidPhone, normalizePhone } from "@/lib/phone";
import { searchKey, titleCaseName } from "@/lib/text";

describe("dinheiro", () => {
  it.each([
    ["45", 4500],
    ["45,9", 4590],
    ["45,90", 4590],
    ["R$ 1.234,50", 123450],
    ["1.234", 123400],
    ["12.5", 1250],
    ["0,10", 10],
  ])("%s → %i centavos", (input, cents) => {
    expect(parseBRL(input)).toBe(cents);
  });

  it.each(["", "abc", "1,234", "-5", "1.2.3,4"])("recusa %s", (input) => {
    expect(parseBRL(input)).toBeNull();
  });

  it("formata em reais sem erro de arredondamento", () => {
    expect(formatBRL(10 + 20)).toBe("R$ 0,30");
    expect(formatBRL(123450)).toBe("R$ 1.234,50");
  });
});

describe("telefone", () => {
  it("normaliza com ou sem +55", () => {
    expect(normalizePhone("+55 (11) 98765-4321")).toBe("11987654321");
    expect(normalizePhone("")).toBeNull();
  });
  it("valida celular e fixo", () => {
    expect(isValidPhone("11987654321")).toBe(true);
    expect(isValidPhone("1132654321")).toBe(true);
    expect(isValidPhone("11887654321")).toBe(false);
    expect(isValidPhone("987654321")).toBe(false);
  });
  it("formata", () => {
    expect(formatPhone("11987654321")).toBe("(11) 98765-4321");
  });
});

describe("texto e datas", () => {
  it("chave de busca e nome", () => {
    expect(searchKey("  Joélson  ÁVILA ")).toBe("joelson avila");
    expect(titleCaseName("MARIA DOS SANTOS")).toBe("Maria dos Santos");
  });
  it("dia local vira intervalo de 24h em Brasília", () => {
    const { start, end } = dayRange("2026-12-17");
    expect(start.toISOString()).toBe("2026-12-17T03:00:00.000Z");
    expect(end.toISOString()).toBe("2026-12-18T03:00:00.000Z");
    expect(localDay(new Date("2026-12-18T02:59:00Z"))).toBe("2026-12-17");
  });
});
