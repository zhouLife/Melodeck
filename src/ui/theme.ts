// Google Material You (M3) Dark Handheld design tokens for Steam Deck (1280x800 scaled ~854x534 CSS px).
// High-contrast tonal surface hierarchy, dynamic provider accents, and tactile gamepad focus geometry.

export type ProviderPalette = {
  accent: string;
  onAccent: string;
  accentSoft: string;
};

export const PROVIDER_PALETTES: Record<"local" | "qq" | "ncm" | "audius" | "radio", ProviderPalette> = {
  local: {
    accent: "#a8c7fa", // Material Dynamic Sky Blue (contrast > 10:1 on dark surface)
    onAccent: "#062e6f",
    accentSoft: "rgba(168, 199, 250, 0.18)",
  },
  audius: {
    accent: "#d0bcff", // Material Dynamic Lavender
    onAccent: "#381e72",
    accentSoft: "rgba(208, 188, 255, 0.18)",
  },
  radio: {
    accent: "#ffcf70", // Material Dynamic Amber Gold
    onAccent: "#3f2b00",
    accentSoft: "rgba(255, 207, 112, 0.18)",
  },
  qq: {
    accent: "#6dd58c", // Material Dynamic Mint Green (contrast > 9.5:1 on dark surface)
    onAccent: "#003919",
    accentSoft: "rgba(109, 213, 140, 0.18)",
  },
  ncm: {
    accent: "#ff897d", // Material Dynamic Coral (contrast > 7.8:1 on dark surface)
    onAccent: "#56110e",
    accentSoft: "rgba(255, 137, 125, 0.18)",
  },
};

export const theme = {
  bg: "#101318", // M3 Dark Surface (OLED-friendly blue-slate charcoal)
  surface1: "#171b22", // Surface Container Low
  surface2: "#1e242e", // Surface Container
  surface3: "#262e3b", // Surface Container High
  surfaceHighest: "#303949", // Surface Container Highest
  accent: "#a8c7fa", // Default Material You Dynamic Primary
  onAccent: "#062e6f",
  text: "#e8ecf4", // On-Surface (14.8:1 contrast on bg)
  textDim: "#a7b1c4", // On-Surface-Variant (7.4:1 contrast on bg, WCAG AAA/AA)
  textMuted: "#7d889c",
  outline: "rgba(196, 208, 228, 0.14)",
  outlineStrong: "rgba(196, 208, 228, 0.28)",
  listHighlight: "linear-gradient(90deg, rgba(168, 199, 250, 0.16), rgba(168, 199, 250, 0.03))",
  radiusSm: 10,
  radius: 16, // M3 Medium-Large rounded card geometry
  radiusLg: 22,
  radiusPill: 999,
};

// mm:ss
export function fmtTime(sec: number): string {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}
