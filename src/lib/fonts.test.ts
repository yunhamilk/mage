import { describe, expect, it } from "vitest";
import { asChoice, cleanFontName, fontStack } from "./fonts.ts";

describe("fonts", () => {
  it("keeps font names safe to use in a style", () => {
    expect(cleanFontName("  Avenir   Next ")).toBe("Avenir Next");
    // Quotes, semicolons and braces can't sneak into the style.
    expect(cleanFontName('Evil"; } body { display:none')).toBe("Evil body displaynone");
    expect(cleanFontName("Comic Sans MS")).toBe("Comic Sans MS");
    expect(cleanFontName("")).toBe("");
  });

  it("turns a choice into a font list, falling back to the default", () => {
    expect(fontStack("serif")).toContain("Georgia");
    expect(fontStack("custom", "Avenir Next")).toMatch(/^"Avenir Next", "Inter"/);
    expect(fontStack("custom", "")).toMatch(/^"Inter"/);
    expect(fontStack("custom", '"};')).toMatch(/^"Inter"/);
  });

  it("reads saved choices, including older ones", () => {
    expect(asChoice("serif")).toBe("serif");
    expect(asChoice("mono")).toBe("mono");
    expect(asChoice("custom")).toBe("custom");
    expect(asChoice(null)).toBe("default");
    expect(asChoice("comic")).toBe("default");
  });
});
