// Handheld UI Appearance, OLED Burn-In Shift & In-Game 2-Line Floating Lyrics Settings.
// Persisted in localStorage and live-reactive across Page, QAM, and Global Game Overlay.

import { CSSProperties, useEffect, useState } from "react";

import { Provider } from "../api";
import { PROVIDER_PALETTES } from "./theme";

export type UiStyle = "material" | "oled" | "vinyl" | "cyber";
export type OverlayPosition = "top" | "bottom";

export const UI_STYLES: UiStyle[] = ["material", "oled", "vinyl", "cyber"];

const STYLE_KEY = "melodeck-ui-style";
const OVERLAY_KEY = "melodeck-game-lyrics";
const OVERLAY_POS_KEY = "melodeck-game-lyrics-pos";

export type StyleTokens = {
  bg: string;
  surface1: string;
  surface2: string;
  surface3: string;
  surfaceHighest: string;
  text: string;
  textDim: string;
  textMuted: string;
  outline: string;
  outlineStrong: string;
  accentOverride?: string;
  onAccentOverride?: string;
  radiusCard: number;
  ambientOpacity: number;
};

export const STYLE_PRESETS: Record<UiStyle, StyleTokens> = {
  material: {
    bg: "#101318",
    surface1: "#171b22",
    surface2: "#1e242e",
    surface3: "#262e3b",
    surfaceHighest: "#303949",
    text: "#e8ecf4",
    textDim: "#a7b1c4",
    textMuted: "#7d889c",
    outline: "rgba(196, 208, 228, 0.14)",
    outlineStrong: "rgba(196, 208, 228, 0.28)",
    accentOverride: "#a8c7fa",
    onAccentOverride: "#062e6f",
    radiusCard: 16,
    ambientOpacity: 0.22,
  },
  oled: {
    bg: "#000000",
    surface1: "#07080b",
    surface2: "#111318",
    surface3: "#1c1f26",
    surfaceHighest: "#262a34",
    // Slightly softened off-white reduces subpixel wear on Steam Deck OLED while keeping >15:1 contrast
    text: "#e4e8f0",
    textDim: "#969da9",
    textMuted: "#6c7380",
    outline: "rgba(228, 232, 240, 0.11)",
    outlineStrong: "rgba(228, 232, 240, 0.24)",
    accentOverride: "#e2e7f0",
    onAccentOverride: "#050608",
    radiusCard: 14,
    ambientOpacity: 0.08,
  },
  vinyl: {
    bg: "#14100d",
    surface1: "#1d1713",
    surface2: "#261f1a",
    surface3: "#322922",
    surfaceHighest: "#3e332b",
    text: "#f4ece3",
    textDim: "#bfa995",
    textMuted: "#8f7a68",
    outline: "rgba(245, 198, 146, 0.16)",
    outlineStrong: "rgba(245, 198, 146, 0.34)",
    accentOverride: "#f4b976",
    onAccentOverride: "#2c1700",
    radiusCard: 18,
    ambientOpacity: 0.26,
  },
  cyber: {
    bg: "#090b14",
    surface1: "#111526",
    surface2: "#181d35",
    surface3: "#22294a",
    surfaceHighest: "#2c355e",
    text: "#ecf2ff",
    textDim: "#9da9cf",
    textMuted: "#6f7ca6",
    outline: "rgba(76, 230, 216, 0.2)",
    outlineStrong: "rgba(76, 230, 216, 0.42)",
    accentOverride: "#4ce6d8",
    onAccentOverride: "#022624",
    radiusCard: 12,
    ambientOpacity: 0.3,
  },
};

function readInitialStyle(): UiStyle {
  try {
    const saved = localStorage.getItem(STYLE_KEY) as UiStyle | null;
    if (saved && UI_STYLES.includes(saved)) return saved;
  } catch {
    /* ignore */
  }
  return "material";
}

function readInitialOverlay(): boolean {
  try {
    return localStorage.getItem(OVERLAY_KEY) === "1";
  } catch {
    return false;
  }
}

function readInitialOverlayPos(): OverlayPosition {
  try {
    return localStorage.getItem(OVERLAY_POS_KEY) === "bottom" ? "bottom" : "top";
  } catch {
    return "top";
  }
}

let currentStyle: UiStyle = readInitialStyle();
let currentOverlay: boolean = readInitialOverlay();
let currentOverlayPos: OverlayPosition = readInitialOverlayPos();

const styleListeners = new Set<(s: UiStyle) => void>();
const overlayListeners = new Set<(cfg: { enabled: boolean; position: OverlayPosition }) => void>();

export function getUiStyle(): UiStyle {
  return currentStyle;
}

export function setUiStyle(next: UiStyle): void {
  if (!UI_STYLES.includes(next) || next === currentStyle) return;
  currentStyle = next;
  try {
    localStorage.setItem(STYLE_KEY, next);
  } catch {
    /* ignore */
  }
  for (const fn of [...styleListeners]) {
    try {
      fn(next);
    } catch {
      /* ignore */
    }
  }
}

export function cycleUiStyle(): UiStyle {
  const idx = UI_STYLES.indexOf(currentStyle);
  const next = UI_STYLES[(idx + 1) % UI_STYLES.length];
  setUiStyle(next);
  return next;
}

export function useUiStyle(): UiStyle {
  const [style, setStyle] = useState<UiStyle>(currentStyle);
  useEffect(() => {
    styleListeners.add(setStyle);
    setStyle(currentStyle);
    return () => {
      styleListeners.delete(setStyle);
    };
  }, []);
  return style;
}

function emitOverlay() {
  const snap = { enabled: currentOverlay, position: currentOverlayPos };
  for (const fn of [...overlayListeners]) {
    try {
      fn(snap);
    } catch {
      /* ignore */
    }
  }
}

export function setGameLyricsEnabled(enabled: boolean): void {
  if (currentOverlay === enabled) return;
  currentOverlay = enabled;
  try {
    localStorage.setItem(OVERLAY_KEY, enabled ? "1" : "0");
  } catch {
    /* ignore */
  }
  emitOverlay();
}

export function setGameLyricsPosition(position: OverlayPosition): void {
  if (currentOverlayPos === position) return;
  currentOverlayPos = position;
  try {
    localStorage.setItem(OVERLAY_POS_KEY, position);
  } catch {
    /* ignore */
  }
  emitOverlay();
}

export function useGameLyricsConfig(): { enabled: boolean; position: OverlayPosition } {
  const [cfg, setCfg] = useState(() => ({ enabled: currentOverlay, position: currentOverlayPos }));
  useEffect(() => {
    overlayListeners.add(setCfg);
    setCfg({ enabled: currentOverlay, position: currentOverlayPos });
    return () => {
      overlayListeners.delete(setCfg);
    };
  }, []);
  return cfg;
}

export function resolveUiVars(style: UiStyle, provider: Provider): CSSProperties {
  const tokens = STYLE_PRESETS[style];
  const basePalette =
    provider === "qq"
      ? PROVIDER_PALETTES.qq
      : provider === "ncm"
        ? PROVIDER_PALETTES.ncm
        : provider === "audius"
          ? PROVIDER_PALETTES.audius
          : provider === "radio"
            ? PROVIDER_PALETTES.radio
            : PROVIDER_PALETTES.local;

  const accent = tokens.accentOverride ?? basePalette.accent;
  const onAccent = tokens.onAccentOverride ?? basePalette.onAccent;

  return {
    "--md-bg": tokens.bg,
    "--md-surface-1": tokens.surface1,
    "--md-surface-2": tokens.surface2,
    "--md-surface-3": tokens.surface3,
    "--md-surface-highest": tokens.surfaceHighest,
    "--md-on-surface": tokens.text,
    "--md-on-surface-variant": tokens.textDim,
    "--md-text-muted": tokens.textMuted,
    "--md-outline": tokens.outline,
    "--md-outline-strong": tokens.outlineStrong,
    "--md-accent": accent,
    "--md-on-accent": onAccent,
    "--md-accent-container": `color-mix(in oklab, ${accent} 20%, ${tokens.surface2})`,
    "--md-accent-glow": `color-mix(in oklab, ${accent} 32%, transparent)`,
    "--md-radius-card": `${tokens.radiusCard}px`,
  } as CSSProperties;
}
