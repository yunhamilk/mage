import { describe, expect, it } from "vitest";
import { THEME_PRESETS, cleanColors, contrastRatio, cssVars, shownColor, themeCss } from "./themeColors.ts";

describe("your own text and background colors", () => {
  it("keeps only proper colors", () => {
    expect(cleanColors(null)).toEqual({});
    expect(cleanColors({ light: { bg: "#FBF7EF", text: "red", h1: "url(x)" }, dark: "nope", other: { bg: "#000000" } })).toEqual({
      light: { bg: "#fbf7ef" },
    });
    expect(cleanColors({ light: {}, dark: { text: "#dddddd" } })).toEqual({ dark: { text: "#dddddd" } });
  });

  it("titles and headings follow the text color until you pick their own", () => {
    expect(shownColor(undefined, "light", "h2")).toBe("#37352f");
    expect(shownColor({ text: "#223344" }, "light", "title")).toBe("#223344");
    expect(shownColor({ text: "#223344", h1: "#aa0000" }, "light", "h1")).toBe("#aa0000");
    expect(shownColor({}, "dark", "bg")).toBe("#191919");
  });

  it("works out the softer shades from the text color", () => {
    const vars = cssVars({ bg: "#141b26", text: "#d6dde8", h1: "#8fb8ff" }, "dark");
    expect(vars).toContain("--bg: #141b26");
    expect(vars).toContain("--text: #d6dde8");
    expect(vars).toContain("--h1-color: #8fb8ff");
    expect(vars.find((v) => v.startsWith("--text-2:"))).toBe("--text-2: color-mix(in srgb, #d6dde8 64%, transparent)");
    expect(vars.some((v) => v.startsWith("--bg-pop:"))).toBe(true);
    expect(vars.some((v) => v.startsWith("--bg-side:"))).toBe(false);
    expect(cssVars({ side: "#eeeeee" }, "light")).toEqual(["--bg-side: #eeeeee"]);
  });

  it("applies each set only in its own mode, whether chosen or matching the system", () => {
    const css = themeCss({ light: { bg: "#fbf7ef" } });
    expect(css).toContain(':root:root[data-theme="light"] { --bg: #fbf7ef;');
    expect(css).toContain("@media (prefers-color-scheme: light) { :root:root:not([data-theme]) { --bg: #fbf7ef;");
    expect(css).not.toContain("dark");
    expect(themeCss({})).toBe("");
  });

  it("measures readability like the web's accessibility guidelines", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
  });

  it("every ready-made set is easy to read", () => {
    for (const p of THEME_PRESETS) {
      const c = (k: "bg" | "side" | "text" | "title" | "h1" | "h2" | "h3") => shownColor(p.colors, p.mode, k);
      expect(contrastRatio(c("text"), c("bg")), `${p.name} text`).toBeGreaterThanOrEqual(7);
      expect(contrastRatio(c("text"), c("side")), `${p.name} sidebar`).toBeGreaterThanOrEqual(7);
      expect(contrastRatio(c("title"), c("bg")), `${p.name} title`).toBeGreaterThanOrEqual(7);
      for (const h of ["h1", "h2", "h3"] as const) expect(contrastRatio(c(h), c("bg")), `${p.name} ${h}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
