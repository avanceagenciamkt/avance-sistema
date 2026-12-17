import { describe, expect, it } from "vitest";
import { accessibleAccent, contrast } from "@/lib/color";
import { can } from "@/server/auth/permissions";

describe("permissões", () => {
  it("atendente registra venda, mas não estorna nem vê finanças", () => {
    expect(can("staff", "sales.create")).toBe(true);
    expect(can("staff", "sales.refund")).toBe(false);
    expect(can("staff", "finance.view")).toBe(false);
    expect(can("staff", "customers.viewPhone")).toBe(false);
  });

  it("dono pode tudo", () => {
    expect(can("owner", "finance.view")).toBe(true);
    expect(can("owner", "team.manage")).toBe(true);
  });
});

describe("cor da loja", () => {
  it.each(["#ffc21a", "#14b87a", "#ffffff", "#7c4dff", "#e8590c"])(
    "%s vira uma cor com contraste mínimo de 4,5:1 com branco",
    (hex) => {
      expect(contrast(accessibleAccent(hex), "#ffffff")).toBeGreaterThanOrEqual(4.5);
    },
  );

  it("mantém uma cor escura que já tem contraste", () => {
    expect(accessibleAccent("#1f2a4d")).toBe("#1f2a4d");
  });

  it("valor inválido cai na cor padrão", () => {
    expect(accessibleAccent("vermelho")).toBe("#c2410c");
  });
});
