import { describe, it, expect } from "vitest";
import { slugify } from "./slug.js";

describe("slugify", () => {
  it("lowercases and joins with hyphens", () => {
    expect(slugify("Fut da Igreja")).toBe("fut-da-igreja");
  });
  it("removes accents and symbols", () => {
    expect(slugify("Ação & Cia!!")).toBe("acao-cia");
  });
  it("throws when nothing usable is left", () => {
    expect(() => slugify("😀😀")).toThrow(/letras ou números/);
  });
  it("never returns a word that is also a fixed page (criar, gerenciar)", () => {
    expect(slugify("Criar")).not.toBe("criar");
    expect(slugify("Gerenciar")).not.toBe("gerenciar");
    expect(slugify("Criar")).toBe("criar-comunidade");
  });
  it("never ends or starts with a hyphen and is at most 50 chars", () => {
    const s = slugify(`${"a".repeat(49)} bbb`);
    expect(s.length).toBeLessThanOrEqual(50);
    expect(s.endsWith("-")).toBe(false);
  });
});
