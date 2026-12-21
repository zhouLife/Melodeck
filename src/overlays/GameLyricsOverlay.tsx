// Global In-Game 2-Line Floating Lyric Overlay (mounted via routerHook.addGlobalComponent).
// Designed specifically for Steam Deck Game Mode while playing games:
// - Displays strictly 2 compact lines (Current Line + Next Line) so it never covers game HUDs
// - 100% click-through (pointer-events: none) and never enters Steam's gamepad focus tree
// - Automatically applies slow OLED pixel-shift orbit to protect Steam Deck OLED panels
// - Auto-hides when paused, when no lyrics exist, or while already viewing the fullscreen /music page

import { useEffect, useState } from "react";

import { Lyric, api } from "../api";
import { usePlayer } from "../player/usePlayer";
import { resolveUiVars, useGameLyricsConfig, useUiStyle } from "../ui/appearance";
import { activeLineIndex, startedLineIndex } from "../ui/lyricActive";
import { ThemeStyles } from "../ui/styles";
import { useAsync } from "../ui/useAsync";
import { usePlayingTick } from "../ui/usePlayingTick";

export function GameLyricsOverlay() {
  const { enabled, position } = useGameLyricsConfig();
  const uiStyle = useUiStyle();
  const { current, playing, posSec, wallMs } = usePlayer();
  const tickRef = usePlayingTick<HTMLDivElement>(enabled && playing, 500);
  const [onMusicRoute, setOnMusicRoute] = useState(false);

  // Avoid duplicating lyrics while user is already inside the fullscreen /music screen
  useEffect(() => {
    const check = () => {
      try {
        const href = window.location?.pathname || window.location?.hash || "";
        setOnMusicRoute(href.includes("/music"));
      } catch {
        setOnMusicRoute(false);
      }
    };
    check();
    const id = setInterval(check, 1000);
    return () => clearInterval(id);
  }, []);

  const lyric = useAsync<Lyric | null>(
    () =>
      enabled && current
        ? api
            .getLyric(current.id, current.name, current.singer, current.duration)
            .catch(() => ({ word_by_word: false, lines: [] }))
        : Promise.resolve(null),
    [enabled, current?.id, current?.name, current?.singer, current?.duration]
  );

  if (!enabled || onMusicRoute || !current || !playing) return null;

  const lines = lyric?.lines ?? [];
  if (lines.length === 0) return null;

  const posMs = (playing ? posSec + (Date.now() - wallMs) / 1000 : posSec) * 1000;
  const active = activeLineIndex(lines, posMs);
  const anchor = active >= 0 ? active : startedLineIndex(lines, posMs);
  const idx = Math.max(0, anchor);
  const line1 = lines[idx];
  const line2 = lines[idx + 1];

  if (!line1) return null;

  return (
    <div
      ref={tickRef}
      className="dm-root"
      style={{
        ...resolveUiVars(uiStyle, null),
        position: "fixed",
        left: 0,
        right: 0,
        top: position === "top" ? 14 : undefined,
        bottom: position === "bottom" ? 20 : undefined,
        display: "flex",
        justifyContent: "center",
        pointerEvents: "none",
        zIndex: 9999,
        padding: "0 1.5rem",
        boxSizing: "border-box",
      }}
    >
      <ThemeStyles />
      <div
        className="dm-oled-shift"
        style={{
          maxWidth: "min(620px, 86vw)",
          padding: "0.48rem 1.25rem",
          borderRadius: 18,
          background: "rgba(8, 10, 14, 0.58)",
          backdropFilter: "blur(12px)",
          WebkitBackdropFilter: "blur(12px)",
          boxShadow: "0 8px 28px rgba(0, 0, 0, 0.45)",
          textAlign: "center",
          display: "flex",
          flexDirection: "column",
          gap: "0.2rem",
        }}
      >
        {/* Line 1: Current active lyric */}
        <div
          style={{
            color: "var(--md-accent)",
            fontSize: "1.06em",
            fontWeight: 700,
            lineHeight: 1.32,
            textShadow: "0 1px 6px rgba(0, 0, 0, 0.85)",
            overflow: "hidden",
            whiteSpace: "nowrap",
            textOverflow: "ellipsis",
          }}
        >
          {line1.text}
        </div>

        {/* Line 2: Translation (if bilingual) or upcoming next lyric line */}
        {(line1.tr || line2) && (
          <div
            style={{
              color: "rgba(232, 236, 244, 0.78)",
              fontSize: "0.86em",
              fontWeight: 500,
              lineHeight: 1.28,
              textShadow: "0 1px 5px rgba(0, 0, 0, 0.85)",
              overflow: "hidden",
              whiteSpace: "nowrap",
              textOverflow: "ellipsis",
            }}
          >
            {line2 ? line2.text : line1.tr}
          </div>
        )}
      </div>
    </div>
  );
}
