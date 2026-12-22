// Global Always-On-Top In-Game 2-Line Floating Lyric Overlay (mounted via routerHook.addGlobalComponent).
// Designed specifically for Steam Deck Game Mode while playing games:
// - Enabled by default; stays always-on-top above games via SteamOS Notification composition layer + max z-index
// - Displays strictly 2 compact lines (Current Line + Next Line) so it never covers game HUDs
// - Supports touch press-and-hold / pointer drag to ANY (x, y) position on screen (persisted in localStorage)
// - Non-pill area stays 100% click-through (pointer-events: none) and never enters Steam's gamepad focus tree
// - Automatically applies slow OLED pixel-shift orbit to protect Steam Deck OLED panels

import { Router, findModuleExport } from "@decky/ui";
import {
  Component,
  PointerEvent as ReactPointerEvent,
  ReactNode,
  TouchEvent as ReactTouchEvent,
  useEffect,
  useRef,
  useState,
} from "react";

import { Lyric, api } from "../api";
import { usePlayer } from "../player/usePlayer";
import {
  resolveUiVars,
  setGameLyricsCoords,
  useFullLyricsScreenActive,
  useGameLyricsConfig,
  useUiStyle,
} from "../ui/appearance";
import { activeLineIndex, startedLineIndex } from "../ui/lyricActive";
import { ThemeStyles } from "../ui/styles";
import { useAsync } from "../ui/useAsync";
import { usePlayingTick } from "../ui/usePlayingTick";

// Resolve Steam's internal useUIComposition hook safely if available in the running Steam client.
// EUIComposition.Notification = 1 keeps the transparent overlay composited over running games in gamescope.
type CompositionHook = (mode: number) => void;
let cachedUseUIComposition: CompositionHook | null | undefined;

function getUseUIComposition(): CompositionHook | null {
  if (cachedUseUIComposition !== undefined) return cachedUseUIComposition;
  try {
    const found = findModuleExport((exp) => {
      if (typeof exp !== "function") return false;
      try {
        return Function.prototype.toString.call(exp).includes("AddMinimumCompositionStateRequest");
      } catch {
        return false;
      }
    });
    cachedUseUIComposition = typeof found === "function" ? (found as CompositionHook) : null;
  } catch {
    cachedUseUIComposition = null;
  }
  return cachedUseUIComposition;
}

class SafeBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    return this.state.hasError ? null : this.props.children;
  }
}

function CompositionKeeper() {
  const hook = getUseUIComposition();
  if (hook) {
    hook(1); // EUIComposition.Notification
  }
  useEffect(() => {
    // Fallback: notify SteamClient/CompositionStateStore directly when hook export changed
    let handle: unknown = null;
    try {
      const store =
        (window as any)?.SteamUIStore?.m_CompositionStateStore ||
        (window as any)?.g_PopupManager?.m_rgPopups?.[0]?.m_popup?.CompositionStateStore;
      if (store && typeof store.AddMinimumCompositionStateRequest === "function") {
        handle = store.AddMinimumCompositionStateRequest(1);
      }
    } catch {
      /* ignore */
    }
    return () => {
      try {
        if (handle && typeof (handle as any).Release === "function") {
          (handle as any).Release();
        } else if (handle && typeof (handle as any).Cancel === "function") {
          (handle as any).Cancel();
        }
      } catch {
        /* ignore */
      }
    };
  }, []);
  return null;
}

function isGameInForeground(): boolean {
  try {
    const mainApp = Router?.MainRunningApp;
    if (!mainApp) return false;
    const focused = (window as any)?.SteamUIStore?.ActiveWindowInstance;
    // In Game Mode, if a game is running and the main Steam library window isn't focused/visible
    if (document.hidden) return true;
    const mainWin = Router?.WindowStore?.GamepadUIMainWindowInstance;
    if (mainWin && focused && focused !== mainWin) return true;
    const path = mainWin?.BrowserWindow?.location?.pathname || "";
    if (path.includes("/apprunning") || path.includes("/game/")) return true;
  } catch {
    /* ignore */
  }
  return false;
}

export function GameLyricsOverlay() {
  const { enabled, coords } = useGameLyricsConfig();
  const fullLyricsMounted = useFullLyricsScreenActive();
  const uiStyle = useUiStyle();
  const { current, playing, posSec, wallMs } = usePlayer();
  const tickRef = usePlayingTick<HTMLDivElement>(enabled && playing, 500);
  const wrapperRef = useRef<HTMLDivElement>(null);

  const [inGame, setInGame] = useState(isGameInForeground);
  const [dragging, setDragging] = useState(false);
  const [dragCoords, setDragCoords] = useState<{ xPct: number; yPct: number } | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    started: boolean;
    startX: number;
    startY: number;
    origXPct: number;
    origYPct: number;
    lastXPct: number;
    lastYPct: number;
    holdTimer: ReturnType<typeof setTimeout> | null;
  }>({
    active: false,
    started: false,
    startX: 0,
    startY: 0,
    origXPct: coords.xPct,
    origYPct: coords.yPct,
    lastXPct: coords.xPct,
    lastYPct: coords.yPct,
    holdTimer: null,
  });

  useEffect(() => {
    const check = () => setInGame(isGameInForeground());
    check();
    const id = setInterval(check, 800);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    return () => {
      if (dragStateRef.current.holdTimer) {
        clearTimeout(dragStateRef.current.holdTimer);
      }
    };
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

  // Hide only when the user is actively looking at the fullscreen NowPlaying lyrics view (NOT inside a game!)
  const hideForNowPlaying = fullLyricsMounted && !inGame;
  if (!enabled || hideForNowPlaying || !current || !playing) return null;

  const lines = lyric?.lines ?? [];
  if (lines.length === 0) return null;

  const posMs = (playing ? posSec + (Date.now() - wallMs) / 1000 : posSec) * 1000;
  const active = activeLineIndex(lines, posMs);
  const anchor = active >= 0 ? active : startedLineIndex(lines, posMs);
  const idx = Math.max(0, anchor);
  const line1 = lines[idx];
  const line2 = lines[idx + 1];
  if (!line1) return null;

  const effCoords = dragCoords ?? coords;

  const getViewportSize = () => {
    const rect = wrapperRef.current?.getBoundingClientRect();
    if (rect && rect.width > 100 && rect.height > 100) {
      return { w: rect.width, h: rect.height };
    }
    return { w: window.innerWidth || 1280, h: window.innerHeight || 800 };
  };

  const beginDrag = (clientX: number, clientY: number) => {
    const st = dragStateRef.current;
    if (st.holdTimer) clearTimeout(st.holdTimer);
    st.active = true;
    st.started = false;
    st.startX = clientX;
    st.startY = clientY;
    st.origXPct = coords.xPct;
    st.origYPct = coords.yPct;
    st.lastXPct = coords.xPct;
    st.lastYPct = coords.yPct;
    st.holdTimer = setTimeout(() => {
      if (st.active) {
        st.started = true;
        setDragging(true);
        setDragCoords({ xPct: st.origXPct, yPct: st.origYPct });
      }
    }, 150);
  };

  const moveDrag = (clientX: number, clientY: number) => {
    const st = dragStateRef.current;
    if (!st.active) return;
    const dx = clientX - st.startX;
    const dy = clientY - st.startY;
    if (!st.started && Math.hypot(dx, dy) > 5) {
      if (st.holdTimer) {
        clearTimeout(st.holdTimer);
        st.holdTimer = null;
      }
      st.started = true;
      setDragging(true);
    }
    if (!st.started) return;
    const { w, h } = getViewportSize();
    const nextX = Math.max(8, Math.min(92, st.origXPct + (dx / w) * 100));
    const nextY = Math.max(1, Math.min(90, st.origYPct + (dy / h) * 100));
    st.lastXPct = nextX;
    st.lastYPct = nextY;
    setDragCoords({ xPct: nextX, yPct: nextY });
  };

  const endDrag = () => {
    const st = dragStateRef.current;
    if (st.holdTimer) {
      clearTimeout(st.holdTimer);
      st.holdTimer = null;
    }
    const didDrag = st.started;
    const fx = st.lastXPct;
    const fy = st.lastYPct;
    st.active = false;
    st.started = false;
    setDragging(false);
    setDragCoords(null);
    if (didDrag) {
      setGameLyricsCoords(fx, fy);
    }
  };

  return (
    <div
      ref={wrapperRef}
      className="dm-root"
      style={{
        ...resolveUiVars(uiStyle, null),
        position: "fixed",
        inset: 0,
        pointerEvents: "none",
        zIndex: 2147483647,
        overflow: "hidden",
      }}
    >
      <SafeBoundary>
        <CompositionKeeper />
      </SafeBoundary>
      <ThemeStyles />
      <div
        ref={tickRef}
        className={dragging ? undefined : "dm-oled-shift"}
        onPointerDown={(e: ReactPointerEvent<HTMLDivElement>) => {
          e.stopPropagation();
          e.currentTarget.setPointerCapture?.(e.pointerId);
          beginDrag(e.clientX, e.clientY);
        }}
        onPointerMove={(e: ReactPointerEvent<HTMLDivElement>) => {
          if (!dragStateRef.current.active) return;
          e.stopPropagation();
          moveDrag(e.clientX, e.clientY);
        }}
        onPointerUp={(e: ReactPointerEvent<HTMLDivElement>) => {
          if (!dragStateRef.current.active) return;
          e.stopPropagation();
          endDrag();
        }}
        onPointerCancel={() => endDrag()}
        onTouchStart={(e: ReactTouchEvent<HTMLDivElement>) => {
          if (e.touches.length === 0) return;
          e.stopPropagation();
          beginDrag(e.touches[0].clientX, e.touches[0].clientY);
        }}
        onTouchMove={(e: ReactTouchEvent<HTMLDivElement>) => {
          if (!dragStateRef.current.active || e.touches.length === 0) return;
          e.stopPropagation();
          moveDrag(e.touches[0].clientX, e.touches[0].clientY);
        }}
        onTouchEnd={() => endDrag()}
        onTouchCancel={() => endDrag()}
        style={{
          position: "fixed",
          left: `${effCoords.xPct}%`,
          top: `${effCoords.yPct}%`,
          transform: "translate(-50%, 0)",
          maxWidth: "min(620px, 86vw)",
          padding: "0.46rem 1.2rem",
          borderRadius: 18,
          background: dragging ? "rgba(8, 12, 20, 0.84)" : "rgba(8, 10, 14, 0.58)",
          border: dragging
            ? "1.5px solid var(--md-accent)"
            : "1px solid rgba(255, 255, 255, 0.08)",
          backdropFilter: "blur(12px)",
          WebkitBackdropFilter: "blur(12px)",
          boxShadow: dragging
            ? "0 12px 36px rgba(0, 0, 0, 0.65), 0 0 0 2px color-mix(in oklab, var(--md-accent) 28%, transparent)"
            : "0 8px 28px rgba(0, 0, 0, 0.45)",
          textAlign: "center",
          display: "flex",
          flexDirection: "column",
          gap: "0.18rem",
          pointerEvents: "auto",
          touchAction: "none",
          userSelect: "none",
          WebkitUserSelect: "none",
          cursor: dragging ? "grabbing" : "grab",
        }}
      >
        {/* Subtle touch-drag pill handle */}
        <div
          aria-hidden="true"
          style={{
            width: dragging ? 40 : 24,
            height: 3,
            borderRadius: 99,
            background: dragging ? "var(--md-accent)" : "rgba(232, 236, 244, 0.24)",
            margin: "0 auto 0.1rem",
            transition: "width 120ms ease, background 120ms ease",
          }}
        />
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

        {/* Line 2: Upcoming next lyric line or translation */}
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
