// Scoped Material You Dark Handheld stylesheet following Modern Web Guidance:
// - Custom properties & tonal color-mix() in oklab (safe in-gamut tints)
// - Natural gamepad & keyboard focus/press feedback (.gpfocus + :focus-visible + :active)
// - Standard scrollbar-color/scrollbar-width with @supports WebKit fallback
// - Scrollability fade mask for lyrics & Forced Colors Mode accessibility fallbacks
// - Strictly scoped to .dm-* classes (zero global resets so Steam/Decky UI is untouched)

import { CSSProperties, createElement } from "react";

import { ProviderPalette, PROVIDER_PALETTES, theme } from "./theme";

export const DM_STYLES = `
.dm-root,
.dm-qam {
  color-scheme: dark;
  --md-bg: ${theme.bg};
  --md-surface-1: ${theme.surface1};
  --md-surface-2: ${theme.surface2};
  --md-surface-3: ${theme.surface3};
  --md-surface-highest: ${theme.surfaceHighest};
  --md-on-surface: ${theme.text};
  --md-on-surface-variant: ${theme.textDim};
  --md-outline: ${theme.outline};
  --md-outline-strong: ${theme.outlineStrong};
  --md-accent: ${theme.accent};
  --md-on-accent: ${theme.onAccent};
  --md-accent-container: color-mix(in oklab, var(--md-accent) 20%, var(--md-surface-2));
  --md-accent-glow: color-mix(in oklab, var(--md-accent) 32%, transparent);
  --scrollbar-thumb: rgba(196, 208, 228, 0.34);
  --scrollbar-track: transparent;
  font-family: "Google Sans", "Noto Sans SC", "Inter", system-ui, -apple-system, sans-serif;
  -webkit-font-smoothing: antialiased;
}

.dm-scroll {
  scrollbar-width: thin;
  scrollbar-color: var(--scrollbar-thumb) var(--scrollbar-track);
  scroll-padding-block: 1.5rem;
}

@supports not (scrollbar-color: auto) {
  .dm-scroll {
    scrollbar-width: auto;
  }
  .dm-scroll::-webkit-scrollbar {
    width: 6px;
    height: 6px;
  }
  .dm-scroll::-webkit-scrollbar-thumb {
    background: var(--scrollbar-thumb);
    border-radius: 999px;
  }
  .dm-scroll::-webkit-scrollbar-track {
    background: var(--scrollbar-track);
  }
}

.dm-lyrics-scroll {
  mask-image: linear-gradient(to bottom, transparent 0%, black 12%, black 88%, transparent 100%);
  -webkit-mask-image: linear-gradient(to bottom, transparent 0%, black 12%, black 88%, transparent 100%);
}

/* Handheld Gamepad & Keyboard Focusable Primitives */
.dm-interactive {
  position: relative;
  cursor: pointer;
  transition: background-color 150ms ease-out, border-color 150ms ease-out, box-shadow 150ms ease-out, color 150ms ease-out;
}

@media (prefers-reduced-motion: no-preference) {
  .dm-interactive {
    transition: transform 160ms cubic-bezier(0.2, 0, 0, 1), background-color 150ms ease-out, border-color 150ms ease-out, box-shadow 150ms ease-out, color 150ms ease-out;
  }
  .dm-card:where(.gpfocus, :focus-visible),
  .dm-hero:where(.gpfocus, :focus-visible) {
    transform: translateY(-2px) scale(1.018);
  }
  .dm-interactive:active {
    transform: scale(0.975);
  }
}

.dm-interactive:where(.gpfocus, :focus-visible) {
  outline: 2.5px solid var(--md-accent) !important;
  outline-offset: 2px;
  box-shadow: 0 0 0 4px color-mix(in oklab, var(--md-accent) 20%, transparent), 0 8px 24px rgba(0, 0, 0, 0.36);
  z-index: 2;
}

.dm-card {
  background: var(--md-surface-1);
  border: 1px solid var(--md-outline);
  border-radius: var(--md-radius-card, ${theme.radius}px);
  corner-shape: squircle;
}

.dm-card:where(.gpfocus, :focus-visible, :hover) {
  background: var(--md-surface-2);
  border-color: color-mix(in oklab, var(--md-accent) 55%, var(--md-outline-strong));
}

.dm-hero {
  border-radius: ${theme.radiusLg}px;
  corner-shape: squircle;
  border: 1px solid var(--md-outline);
}

.dm-row {
  background: transparent;
  border: 1px solid transparent;
  border-radius: 14px;
}

.dm-row[data-playing="true"] {
  background: color-mix(in oklab, var(--md-accent) 14%, var(--md-surface-1));
  border-color: color-mix(in oklab, var(--md-accent) 32%, transparent);
}

.dm-row:where(.gpfocus, :focus-visible, :hover) {
  background: var(--md-surface-2);
  border-color: color-mix(in oklab, var(--md-accent) 45%, transparent);
}

.dm-pill {
  border-radius: 999px;
  border: 1px solid transparent;
}

.dm-pill[data-active="true"] {
  background: var(--md-accent) !important;
  color: var(--md-on-accent) !important;
  font-weight: 700;
}

.dm-pill:not([data-active="true"]) {
  background: transparent;
  color: var(--md-on-surface-variant);
}

.dm-pill:not([data-active="true"]):where(.gpfocus, :focus-visible, :hover) {
  background: var(--md-surface-3);
  color: var(--md-on-surface);
}

.dm-chip {
  background: var(--md-surface-2);
  border: 1px solid var(--md-outline);
  border-radius: 999px;
  color: var(--md-on-surface);
}

.dm-chip[data-active="true"] {
  background: var(--md-accent-container);
  border-color: color-mix(in oklab, var(--md-accent) 60%, transparent);
  color: var(--md-accent);
}

.dm-chip:where(.gpfocus, :focus-visible, :hover) {
  background: var(--md-surface-3);
  border-color: var(--md-accent);
}

/* Material You Tactile Buttons & Play FAB */
.dm-btn-tonal {
  background: var(--md-surface-2) !important;
  color: var(--md-on-surface) !important;
  border: 1px solid var(--md-outline) !important;
  border-radius: 999px !important;
}

.dm-btn-tonal:where(.gpfocus, :focus-visible, :hover) {
  background: var(--md-surface-3) !important;
  border-color: var(--md-accent) !important;
}

.dm-btn-primary {
  background: var(--md-accent) !important;
  color: var(--md-on-accent) !important;
  border: 1px solid transparent !important;
  border-radius: 999px !important;
  font-weight: 700 !important;
}

.dm-btn-primary:where(.gpfocus, :focus-visible, :hover) {
  filter: brightness(1.06);
  box-shadow: 0 0 0 4px color-mix(in oklab, var(--md-accent) 28%, transparent), 0 8px 24px rgba(0, 0, 0, 0.38);
}

/* Clean transparent icon buttons (reference-style: pure crisp icons, soft circle only on focus/hover) */
.dm-media-btn {
  background: transparent !important;
  color: rgba(232, 236, 244, 0.88) !important;
  border: none !important;
  border-radius: 50% !important;
  box-shadow: none !important;
}

.dm-media-btn:where(.gpfocus, :focus-visible, :hover) {
  background: rgba(232, 236, 244, 0.14) !important;
  color: #ffffff !important;
  outline: 2px solid var(--md-accent) !important;
  outline-offset: 2px;
  box-shadow: none !important;
}

/* Pure solid circular Play/Pause center button */
.dm-play-fab {
  background: var(--md-accent) !important;
  color: var(--md-on-accent) !important;
  border: none !important;
  border-radius: 50% !important;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.38) !important;
}

.dm-play-fab:where(.gpfocus, :focus-visible, :hover) {
  outline: none !important;
  filter: brightness(1.06);
  box-shadow: 0 0 0 3px var(--md-bg), 0 0 0 5px var(--md-accent), 0 8px 24px rgba(0, 0, 0, 0.45) !important;
}

.dm-keycap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 1.9em;
  height: 1.45em;
  padding: 0 0.45em;
  border-radius: 6px;
  background: var(--md-surface-3);
  border: 1px solid var(--md-outline-strong);
  color: var(--md-on-surface);
  font-weight: 700;
  font-size: 0.68em;
  letter-spacing: 0.03em;
  flex-shrink: 0;
  box-shadow: inset 0 -1px 0 rgba(0, 0, 0, 0.35);
}

/* Clean touch & gamepad friendly media sliders with solid circular dot thumb */
.dm-slider {
  padding: 0.55rem 0.15rem;
  border-radius: 999px;
  touch-action: none;
  user-select: none;
}

.dm-slider:where(.gpfocus, :focus-visible) {
  outline: none !important;
  box-shadow: none !important;
}

.dm-slider-track {
  position: relative;
  height: 6px;
  background: rgba(232, 236, 244, 0.22);
  border-radius: 999px;
  transition: height 140ms ease-out, background-color 140ms ease-out;
}

.dm-slider:where(.gpfocus, :focus-visible) .dm-slider-track {
  height: 7px;
  background: rgba(232, 236, 244, 0.34);
}

.dm-slider-fill {
  height: 100%;
  background: var(--md-accent);
  border-radius: 999px;
}

/* Plush solid circular scrubber dot for 7-inch handheld touch & gamepad use */
.dm-slider-thumb {
  position: absolute;
  top: 50%;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--md-accent);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.45);
  transform: translate(-50%, -50%);
  transition: transform 140ms ease-out, box-shadow 140ms ease-out;
}

.dm-slider:where(.gpfocus, :focus-visible) .dm-slider-thumb {
  transform: translate(-50%, -50%) scale(1.22);
  background: #ffffff;
  box-shadow: 0 0 0 4px color-mix(in oklab, var(--md-accent) 36%, transparent);
}

.dm-slider-compact .dm-slider-track {
  height: 6px;
  background: rgba(232, 236, 244, 0.22);
}

.dm-slider-compact .dm-slider-fill {
  background: var(--md-accent);
}

.dm-slider-compact .dm-slider-thumb {
  width: 14px;
  height: 14px;
  background: var(--md-accent);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.45);
}

.dm-slider-compact:where(.gpfocus, :focus-visible) .dm-slider-track {
  height: 7px;
  background: rgba(232, 236, 244, 0.34);
}

.dm-slider-compact:where(.gpfocus, :focus-visible) .dm-slider-thumb {
  transform: translate(-50%, -50%) scale(1.22);
  background: #ffffff;
  box-shadow: 0 0 0 4px color-mix(in oklab, var(--md-accent) 36%, transparent);
}

.dm-qam-card {
  background: var(--md-surface-2);
  border: 1px solid var(--md-outline);
  border-radius: 16px;
  corner-shape: squircle;
  padding: 0.75rem;
}

.dm-qam-source {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.7rem 0.85rem;
  border-radius: 16px;
  corner-shape: squircle;
  background: var(--md-surface-2);
  border: 1px solid var(--md-outline);
  color: var(--md-on-surface);
}

.dm-qam-source:where(.gpfocus, :focus-visible, :hover) {
  background: var(--md-surface-3);
  border-color: var(--md-accent);
}

@keyframes dmEq {
  0% { height: 28%; }
  50% { height: 100%; }
  100% { height: 28%; }
}

@keyframes dmSpin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

/* Gentle 180s GPU-composited pixel orbit to prevent OLED burn-in on Steam Deck OLED */
@keyframes dmOledOrbit {
  0%   { transform: translate3d(0px, 0px, 0); }
  20%  { transform: translate3d(7px, 4px, 0); }
  40%  { transform: translate3d(-5px, 6px, 0); }
  60%  { transform: translate3d(-7px, -4px, 0); }
  80%  { transform: translate3d(5px, -6px, 0); }
  100% { transform: translate3d(0px, 0px, 0); }
}

.dm-vinyl-spin {
  animation: none;
}

.dm-oled-shift {
  animation: none;
  will-change: transform;
}

@media (prefers-reduced-motion: no-preference) {
  .dm-vinyl-spin[data-playing="true"] {
    animation: dmSpin 22s linear infinite;
  }
  .dm-oled-shift {
    animation: dmOledOrbit 180s ease-in-out infinite;
  }
}

@media (forced-colors: active) {
  .dm-interactive:where(.gpfocus, :focus-visible) {
    outline: 3px solid Highlight !important;
  }
  .dm-card,
  .dm-hero,
  .dm-qam-card,
  .dm-qam-source {
    border: 1px solid CanvasText !important;
  }
}
`;

export function paletteStyle(palette: ProviderPalette = PROVIDER_PALETTES.local): CSSProperties {
  return {
    "--md-accent": palette.accent,
    "--md-on-accent": palette.onAccent,
    "--md-accent-container": `color-mix(in oklab, ${palette.accent} 20%, ${theme.surface2})`,
    "--md-accent-glow": `color-mix(in oklab, ${palette.accent} 32%, transparent)`,
  } as CSSProperties;
}

export function ThemeStyles() {
  return createElement("style", { id: "dm-m3-styles" }, DM_STYLES);
}
