import { createDarkTheme, createLightTheme, type BrandVariants, type Theme, webDarkTheme, webLightTheme } from "@fluentui/react-components";

const parseHex = (hex: string): [number, number, number] => {
  const clean = hex.replace("#", "").padEnd(6, "0").slice(0, 6);
  const v = parseInt(clean, 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
};

const toHex = (c: [number, number, number]): string =>
  "#" +
  c
    .map((x) =>
      Math.round(Math.max(0, Math.min(255, x)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");

const mixRgb = (a: [number, number, number], b: [number, number, number], t: number): string =>
  toHex([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);

/** Builds a Fluent 2 16-stop BrandVariants ramp around an accent hex colour. */
export function buildBrandRamp(accent: string): BrandVariants {
  const base = parseHex(accent);
  const black: [number, number, number] = [0, 0, 0];
  const white: [number, number, number] = [255, 255, 255];
  return {
    10: mixRgb(base, black, 0.78),
    20: mixRgb(base, black, 0.66),
    30: mixRgb(base, black, 0.54),
    40: mixRgb(base, black, 0.42),
    50: mixRgb(base, black, 0.3),
    60: mixRgb(base, black, 0.18),
    70: mixRgb(base, black, 0.08),
    80: toHex(base),
    90: mixRgb(base, white, 0.12),
    100: mixRgb(base, white, 0.24),
    110: mixRgb(base, white, 0.36),
    120: mixRgb(base, white, 0.48),
    130: mixRgb(base, white, 0.6),
    140: mixRgb(base, white, 0.72),
    150: mixRgb(base, white, 0.84),
    160: mixRgb(base, white, 0.92),
  };
}

/** Creates a Windows 11 Fluent 2 theme matched to the active light/dark mode and accent. */
export function getFluentTheme(mode: "light" | "dark", accent?: string): Theme {
  if (!accent) return mode === "dark" ? webDarkTheme : webLightTheme;
  const brand = buildBrandRamp(accent);
  const base = mode === "dark" ? createDarkTheme(brand) : createLightTheme(brand);
  return {
    ...base,
    fontFamilyBase: '"Segoe UI Variable", "Segoe UI", -apple-system, BlinkMacSystemFont, Inter, ui-sans-serif, system-ui, sans-serif',
    fontFamilyMonospace: '"Cascadia Mono", "Cascadia Code", "JetBrains Mono", ui-monospace, Consolas, monospace',
    borderRadiusNone: "0px",
    borderRadiusSmall: "2px",
    borderRadiusMedium: "4px",
    borderRadiusLarge: "4px",
    borderRadiusXLarge: "6px",
  };
}

/** Applies official Microsoft Fluent 2 theme CSS tokens to :root. */
export function applyFluentTheme(mode: "light" | "dark", accent?: string): Theme {
  const theme = getFluentTheme(mode, accent);
  const style = document.documentElement.style;
  for (const [key, value] of Object.entries(theme)) {
    if (typeof value === "string" || typeof value === "number") {
      style.setProperty(`--${key}`, String(value));
    }
  }
  return theme;
}
