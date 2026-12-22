// Steam Deck Handheld Now Playing Screen:
// - Supports all 4 live themes (Material You Dark, OLED True Black, Warm Vinyl with spinning disc, Cyber Handheld)
// - Supports "Lyrics-Only" fullscreen focus mode (pure large centered lyrics + subtle compact song bar)
// - Touch-draggable & D-pad-controllable scrubber + symmetrical circular transport controls

import { DialogButton, Focusable, GamepadButton } from "@decky/ui";
import { memo, PointerEvent as ReactPointerEvent, RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  FaBars,
  FaCommentDots,
  FaCompress,
  FaExpand,
  FaMusic,
  FaPalette,
  FaPause,
  FaPlay,
  FaRandom,
  FaRedo,
  FaRetweet,
  FaStepBackward,
  FaStepForward,
} from "react-icons/fa";

import { Lyric, LyricLine, PlayMode, api } from "../api";
import { t } from "../i18n";
import { openQueueOverlay } from "../overlays/QueueOverlay";
import {
  commitScrub,
  cycleMode,
  nextTrack,
  prevTrack,
  scrubBy,
  togglePlay,
  usePlayer,
} from "../player/usePlayer";
import { Chip, usePageAutoFocus } from "../ui/AppShell";
import { STYLE_PRESETS, cycleUiStyle, setFullLyricsScreenActive, useUiStyle } from "../ui/appearance";
import { CoverArt } from "../ui/CoverArt";
import { useResolvedCover } from "../ui/localCover";
import { activeLineIndex, startedLineIndex } from "../ui/lyricActive";
import { tapActivate } from "../ui/tapActivate";
import { fmtTime, theme } from "../ui/theme";
import { useAsync } from "../ui/useAsync";
import { usePlayingTick } from "../ui/usePlayingTick";
import { CommentsView } from "./Comments";

const MANUAL_SCROLL_HOLD_MS = 4000;
const SEEK_STEP_SEC = 5;

const modeIcon = (m: PlayMode) =>
  m === "shuffle" ? <FaRandom /> : m === "single_loop" ? <FaRedo /> : <FaRetweet />;

function ThinBar({
  pct,
  label,
  compact = false,
  onAdjust,
  onSeekRatio,
  onLeave,
}: {
  pct: number;
  label: string;
  compact?: boolean;
  onAdjust: (dir: -1 | 1) => void;
  onSeekRatio?: (ratio: number) => void;
  onLeave?: () => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const clamped = Math.max(0, Math.min(100, pct));

  const applyClientX = (clientX: number) => {
    if (!onSeekRatio) return;
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    onSeekRatio(Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)));
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!onSeekRatio) return;
    draggingRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    applyClientX(e.clientX);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    applyClientX(e.clientX);
  };

  const onPointerUp = () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    onLeave?.();
  };

  return (
    <Focusable
      className={`dm-interactive dm-slider${compact ? " dm-slider-compact" : ""}`}
      aria-label={label}
      onActivate={() => {}}
      {...{
        onGamepadDirection: (evt: { detail?: { button?: number } }) => {
          const b = evt?.detail?.button;
          if (b === GamepadButton.DIR_LEFT) onAdjust(-1);
          else if (b === GamepadButton.DIR_RIGHT) onAdjust(1);
          else {
            onLeave?.();
            return false;
          }
          return true;
        },
      }}
    >
      <div
        ref={trackRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        style={{ padding: "8px 0", margin: "-8px 0", cursor: "pointer" }}
      >
        <div className="dm-slider-track">
          <div className="dm-slider-fill" style={{ width: `${clamped}%` }} />
          <div className="dm-slider-thumb" style={{ left: `${clamped}%` }} />
        </div>
      </div>
    </Focusable>
  );
}

function TransportBtn({
  onClick,
  initialFocus,
  primary = false,
  label,
  children,
}: {
  onClick: () => void;
  initialFocus?: boolean;
  primary?: boolean;
  label?: string;
  children: React.ReactNode;
}) {
  return (
    <DialogButton
      className={`dm-interactive ${primary ? "dm-play-fab" : "dm-media-btn"}`}
      aria-label={label}
      onClick={onClick}
      {...(initialFocus ? ({ autoFocus: true } as object) : {})}
      style={{
        minWidth: 0,
        width: primary ? 52 : 38,
        height: primary ? 52 : 38,
        padding: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: primary ? "1.2em" : "1.08em",
      }}
    >
      {children}
    </DialogButton>
  );
}

function VinylArtwork({ cover, playing }: { cover: string; playing: boolean }) {
  return (
    <div
      className="dm-vinyl-spin"
      data-playing={playing ? "true" : "false"}
      style={{
        position: "relative",
        width: "min(100%, 206px)",
        aspectRatio: "1",
        borderRadius: "50%",
        padding: 18,
        boxSizing: "border-box",
        background:
          "repeating-radial-gradient(circle at center, #1b1715 0px, #1b1715 2px, #25201c 3px, #151210 5px)",
        border: "2px solid rgba(244, 185, 118, 0.28)",
        boxShadow: "0 18px 40px rgba(0, 0, 0, 0.6)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <CoverArt
        src={cover}
        radius="50%"
        style={{ width: "100%", height: "100%", border: "2px solid rgba(244, 185, 118, 0.35)" }}
      />
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          width: 18,
          height: 18,
          borderRadius: "50%",
          background: "#14100d",
          border: "2px solid rgba(244, 185, 118, 0.55)",
        }}
      />
    </div>
  );
}

type LyricStageMode = "standard" | "full" | "dual";

export function NowPlaying({ comments = false }: { comments?: boolean }) {
  const { current, playing, posSec, wallMs, scrubTarget, mode, queueMode } = usePlayer();
  const initialFocus = usePageAutoFocus();
  const uiStyle = useUiStyle();
  const tokens = STYLE_PRESETS[uiStyle];
  const [pane, setPane] = useState<"lyric" | "comments">("lyric");
  const [stageMode, setStageMode] = useState<LyricStageMode>("standard");
  const lyricsOnly = stageMode !== "standard";
  const tickRef = usePlayingTick<HTMLDivElement>(playing, pane === "lyric" ? 500 : 1000);

  const toggleFullLyrics = () => {
    setPane("lyric");
    setStageMode((m) => (m === "standard" ? "full" : m === "full" ? "dual" : "full"));
  };

  const exitLyricsMode = () => {
    setStageMode("standard");
  };

  useEffect(() => setPane("lyric"), [current?.id]);
  useEffect(() => commitScrub, []);
  useEffect(() => {
    setFullLyricsScreenActive(true);
    return () => setFullLyricsScreenActive(false);
  }, []);

  const lyric = useAsync<Lyric | null>(
    () =>
      current
        ? api
            .getLyric(current.id, current.name, current.singer, current.duration)
            .catch(() => ({ word_by_word: false, lines: [] }))
        : Promise.resolve(null),
    [current?.id, current?.name, current?.singer, current?.duration]
  );
  const resolvedCover = useResolvedCover(current?.cover);

  if (!current) {
    return (
      <div
        style={{
          margin: "auto",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: "0.75rem",
          color: "var(--md-on-surface-variant)",
        }}
      >
        <div
          style={{
            width: 68,
            height: 68,
            borderRadius: 22,
            background: "var(--md-surface-2)",
            border: "1px solid var(--md-outline)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: "1.6em",
            color: "var(--md-accent)",
          }}
        >
          <FaMusic />
        </div>
        <div style={{ fontSize: "1.02em", fontWeight: 600 }}>{t("nothingPlaying")}</div>
      </div>
    );
  }

  const posMs = (scrubTarget ?? (playing ? posSec + (Date.now() - wallMs) / 1000 : posSec)) * 1000;
  const dur = current.duration || 0;
  const isLive = current.id.startsWith("radio:");

  return (
    <Focusable
      ref={tickRef as never}
      onSecondaryButton={
        comments && !lyricsOnly ? () => setPane(pane === "lyric" ? "comments" : "lyric") : undefined
      }
      onSecondaryActionDescription={
        comments && !lyricsOnly ? (pane === "lyric" ? t("comments") : t("lyrics")) : undefined
      }
      onCancelButton={lyricsOnly ? exitLyricsMode : undefined}
      onCancelActionDescription={lyricsOnly ? t("exitLyricsOnly") : undefined}
      style={{
        position: "relative",
        display: "flex",
        gap: lyricsOnly ? 0 : "1.35rem",
        height: "100%",
        minHeight: 0,
        flexGrow: 1,
        minWidth: 0,
        overflow: "hidden",
        boxSizing: "border-box",
        borderRadius: theme.radiusLg,
        padding: lyricsOnly ? "0.75rem 1.25rem" : "0.85rem 1rem",
        background: "var(--md-surface-1)",
        border: "1px solid var(--md-outline)",
      }}
    >
      {/* Dynamic ambient backdrop derived from current cover */}
      {resolvedCover && (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: "-20%",
            backgroundImage: `url(${resolvedCover})`,
            backgroundSize: "cover",
            backgroundPosition: "center",
            filter: "blur(56px) saturate(1.45)",
            opacity: lyricsOnly ? Math.min(0.32, tokens.ambientOpacity + 0.08) : tokens.ambientOpacity,
            pointerEvents: "none",
          }}
        />
      )}
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: 0,
          background:
            uiStyle === "oled"
              ? "linear-gradient(180deg, rgba(0, 0, 0, 0.78), rgba(0, 0, 0, 0.9))"
              : "radial-gradient(circle at 22% 35%, color-mix(in oklab, var(--md-accent) 16%, transparent), rgba(10, 12, 18, 0.74) 72%)",
          pointerEvents: "none",
        }}
      />

      {/* Left Stage (hidden cleanly when Lyrics-Only mode is active) */}
      {!lyricsOnly && (
        <div
          style={{
            position: "relative",
            zIndex: 1,
            flex: "0 0 39%",
            height: "100%",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: "0.55rem",
            overflow: "hidden",
            paddingBottom: "0.3rem",
            boxSizing: "border-box",
          }}
        >
          <div
            style={{
              flex: "1 1 0",
              minHeight: 0,
              width: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {uiStyle === "vinyl" ? (
              <VinylArtwork cover={current.cover} playing={playing} />
            ) : (
              <CoverArt
                src={current.cover}
                radius={uiStyle === "cyber" ? 12 : 20}
                style={{
                  width: "min(100%, 210px)",
                  maxHeight: "100%",
                  aspectRatio: "1",
                  boxShadow:
                    uiStyle === "cyber"
                      ? "0 0 28px color-mix(in oklab, var(--md-accent) 28%, transparent), 0 14px 32px rgba(0,0,0,0.55)"
                      : "0 16px 36px rgba(0, 0, 0, 0.48)",
                }}
              />
            )}
          </div>

          <div style={{ textAlign: "center", width: "100%", padding: "0 0.25rem", boxSizing: "border-box" }}>
            <div
              style={{
                color: "var(--md-on-surface)",
                fontSize: "1.18em",
                fontWeight: 700,
                lineHeight: 1.25,
                overflow: "hidden",
                whiteSpace: "nowrap",
                textOverflow: "ellipsis",
              }}
            >
              {current.name}
            </div>
            <div
              style={{
                color: "var(--md-on-surface-variant)",
                fontSize: "0.88em",
                marginTop: "0.2rem",
                overflow: "hidden",
                whiteSpace: "nowrap",
                textOverflow: "ellipsis",
              }}
            >
              {current.singer || t("localUnknownArtist")}
            </div>
          </div>

          <Focusable flow-children="column" style={{ width: "100%", maxWidth: 300 }}>
            {isLive ? (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
                <div className="dm-slider-track">
                  <div className="dm-slider-fill" style={{ width: "100%" }} />
                </div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    fontSize: "0.76em",
                    fontWeight: 700,
                    color: "var(--md-accent)",
                  }}
                >
                  <span>● {t("liveBadge")}</span>
                  <span style={{ color: "var(--md-on-surface-variant)", fontWeight: 500 }}>
                    {fmtTime(posMs / 1000)}
                  </span>
                </div>
              </div>
            ) : (
              <>
                <ThinBar
                  label="Seek"
                  pct={dur > 0 ? (posMs / 1000 / dur) * 100 : 0}
                  onAdjust={(d) => scrubBy(d * SEEK_STEP_SEC)}
                  onSeekRatio={(ratio) => {
                    if (dur > 0) scrubBy(ratio * dur - posMs / 1000);
                  }}
                  onLeave={commitScrub}
                />
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    color: "var(--md-on-surface-variant)",
                    fontSize: "0.75em",
                    fontVariantNumeric: "tabular-nums",
                    marginTop: "-0.1rem",
                  }}
                >
                  <span>{fmtTime(posMs / 1000)}</span>
                  <span>{fmtTime(dur)}</span>
                </div>
              </>
            )}

            <Focusable
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "0.35rem",
                marginTop: "0.7rem",
                padding: "6px 6px",
              }}
            >
              <TransportBtn onClick={openQueueOverlay} label={t("queueTitle")}>
                <FaBars />
              </TransportBtn>
              {queueMode !== "radio" && (
                <TransportBtn onClick={prevTrack} label="Previous">
                  <FaStepBackward />
                </TransportBtn>
              )}
              <TransportBtn onClick={togglePlay} initialFocus={initialFocus} primary label={t("playPause")}>
                {playing ? <FaPause /> : <FaPlay />}
              </TransportBtn>
              <TransportBtn onClick={nextTrack} label={t("nextTrack")}>
                <FaStepForward />
              </TransportBtn>
              {queueMode !== "radio" && (
                <TransportBtn onClick={cycleMode} label="Play mode">
                  {modeIcon(mode)}
                </TransportBtn>
              )}
            </Focusable>
          </Focusable>
        </div>
      )}

      {/* Right Stage (or 100% Fullscreen Stage in Lyrics-Only Mode) */}
      <div
        style={{
          position: "relative",
          zIndex: 1,
          flexGrow: 1,
          minWidth: 0,
          height: "100%",
          display: "flex",
          flexDirection: "column",
          borderRadius: lyricsOnly ? 0 : 18,
          background: lyricsOnly ? "transparent" : "rgba(10, 12, 18, 0.48)",
          border: lyricsOnly ? "none" : "1px solid var(--md-outline)",
          padding: lyricsOnly ? "0.2rem 0.4rem" : "0.7rem 1rem",
          boxSizing: "border-box",
          overflow: "hidden",
        }}
      >
        {/* Header Bar: in Lyrics-Only shows compact track identity + Play/Pause + Theme + Exit; in normal shows Lyrics + Theme + Lyrics-Only */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.6rem",
            paddingBottom: "0.5rem",
            marginBottom: "0.25rem",
            borderBottom: lyricsOnly ? "1px solid rgba(255,255,255,0.08)" : "1px solid var(--md-outline)",
            flexShrink: 0,
          }}
        >
          {lyricsOnly ? (
            <div style={{ display: "flex", alignItems: "center", gap: "0.65rem", minWidth: 0 }}>
              <CoverArt src={current.cover} size={30} radius={8} />
              <div style={{ minWidth: 0 }}>
                <span style={{ color: "var(--md-on-surface)", fontWeight: 700, fontSize: "0.94em" }}>
                  {current.name}
                </span>
                <span style={{ color: "var(--md-on-surface-variant)", fontSize: "0.84em", marginLeft: "0.55rem" }}>
                  {current.singer || t("localUnknownArtist")}
                </span>
              </div>
              <span
                style={{
                  color: "var(--md-on-surface-variant)",
                  fontSize: "0.78em",
                  fontVariantNumeric: "tabular-nums",
                  marginLeft: "0.4rem",
                  flexShrink: 0,
                }}
              >
                {fmtTime(posMs / 1000)} / {fmtTime(dur)}
              </span>
            </div>
          ) : (
            <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontSize: "0.86em", fontWeight: 700, color: "var(--md-on-surface)" }}>
              {pane === "comments" ? (
                <FaCommentDots style={{ color: "var(--md-accent)" }} />
              ) : (
                <FaMusic style={{ color: "var(--md-accent)" }} />
              )}
              <span>{pane === "comments" ? t("comments") : t("lyrics")}</span>
            </div>
          )}

          <Focusable style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexShrink: 0 }}>
            {comments && !lyricsOnly && (
              <div style={{ display: "flex", alignItems: "center", gap: "0.3rem", fontSize: "0.76em", color: "var(--md-on-surface-variant)", marginRight: "0.2rem" }}>
                <Chip>X</Chip>
                <span>{pane === "lyric" ? t("comments") : t("lyrics")}</span>
              </div>
            )}

            {lyricsOnly && (
              <Focusable
                className="dm-interactive dm-chip"
                aria-label={t("playPause")}
                {...tapActivate(togglePlay)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: 34,
                  height: 30,
                  fontSize: "0.82em",
                  color: "var(--md-accent)",
                  cursor: "pointer",
                }}
              >
                {playing ? <FaPause /> : <FaPlay />}
              </Focusable>
            )}

            <Focusable
              className="dm-interactive dm-chip"
              aria-label={t("uiStyle")}
              {...tapActivate(() => cycleUiStyle())}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.35rem",
                padding: "0.26rem 0.65rem",
                fontSize: "0.78em",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              <FaPalette style={{ color: "var(--md-accent)" }} />
              <span>{t(`style_${uiStyle}` as any)}</span>
            </Focusable>

            <Focusable
              className="dm-interactive dm-chip"
              data-active={stageMode === "dual" ? "true" : "false"}
              aria-label={
                stageMode === "standard"
                  ? t("lyricsOnly")
                  : stageMode === "full"
                    ? t("dualLineMode")
                    : t("lyricsOnly")
              }
              {...tapActivate(toggleFullLyrics)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.35rem",
                padding: "0.26rem 0.7rem",
                fontSize: "0.78em",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              <FaExpand />
              <span>{stageMode === "full" ? t("dualLineMode") : t("lyricsOnly")}</span>
            </Focusable>

            {lyricsOnly && (
              <Focusable
                className="dm-interactive dm-btn-primary"
                aria-label={t("exitLyricsOnly")}
                autoFocus
                {...tapActivate(exitLyricsMode)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.35rem",
                  padding: "0.26rem 0.78rem",
                  fontSize: "0.78em",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                <FaCompress />
                <span>{t("exitLyricsOnly")}</span>
              </Focusable>
            )}
          </Focusable>
        </div>

        <div style={{ flexGrow: 1, minHeight: 0, display: "flex" }}>
          {pane === "comments" && current && !lyricsOnly ? (
            <CommentsView songId={current.id} />
          ) : stageMode === "dual" ? (
            <DualLineLyricView lyric={lyric} posMs={posMs} onExit={exitLyricsMode} />
          ) : (
            <LyricView lyric={lyric} posMs={posMs} focusedStage={lyricsOnly} />
          )}
        </div>
      </div>
    </Focusable>
  );
}

// Minimal 2-Line Lyric Stage (Current Line + Next Line) with built-in OLED anti-burn-in pixel shift
function DualLineLyricView({
  lyric,
  posMs,
  onExit,
}: {
  lyric: Lyric | null;
  posMs: number;
  onExit: () => void;
}) {
  const lines = lyric?.lines ?? [];
  if (!lyric) {
    return <div style={{ margin: "auto", color: "var(--md-on-surface-variant)" }}>{t("loading")}</div>;
  }
  if (lines.length === 0) {
    return (
      <Focusable
        {...tapActivate(onExit)}
        onOKActionDescription={t("exitLyricsOnly")}
        style={{ margin: "auto", color: "var(--md-on-surface-variant)", padding: "1rem 2rem", cursor: "pointer" }}
      >
        {t("noLyric")}
      </Focusable>
    );
  }
  const active = activeLineIndex(lines, posMs);
  const anchor = active >= 0 ? active : startedLineIndex(lines, posMs);
  const idx = Math.max(0, anchor);
  const cur = lines[idx];
  const next = lines[idx + 1];

  return (
    <Focusable
      className="dm-oled-shift"
      {...tapActivate(onExit)}
      onOKActionDescription={t("exitLyricsOnly")}
      style={{
        flexGrow: 1,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: "1.45rem",
        padding: "1rem 2rem",
        textAlign: "center",
        cursor: "pointer",
      }}
    >
      <div style={{ maxWidth: "92%" }}>
        <div
          style={{
            fontSize: "1.9em",
            fontWeight: 700,
            lineHeight: 1.35,
            color: "var(--md-accent)",
            textShadow: "0 4px 20px rgba(0, 0, 0, 0.45)",
          }}
        >
          <LineText line={cur} active wordByWord={lyric.word_by_word} posMs={posMs} />
        </div>
        {cur.tr && (
          <div style={{ fontSize: "1em", color: "var(--md-on-surface-variant)", marginTop: "0.35rem" }}>
            {cur.tr}
          </div>
        )}
      </div>

      {next && (
        <div style={{ maxWidth: "85%", opacity: 0.52 }}>
          <div style={{ fontSize: "1.25em", fontWeight: 500, lineHeight: 1.4, color: "var(--md-on-surface)" }}>
            {next.text}
          </div>
          {next.tr && (
            <div style={{ fontSize: "0.84em", color: "var(--md-on-surface-variant)", marginTop: "0.2rem" }}>
              {next.tr}
            </div>
          )}
        </div>
      )}
    </Focusable>
  );
}

function useLyricPosition(lyric: Lyric | null, posMs: number) {
  const boxRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const manualUntil = useRef(0);
  const positionedLyric = useRef<Lyric | null>(null);
  const lines = lyric?.lines ?? [];
  const anchor = startedLineIndex(lines, posMs);
  const active = activeLineIndex(lines, posMs);

  useLayoutEffect(() => {
    if (!lyric?.lines.length) {
      positionedLyric.current = null;
      return;
    }
    const box = boxRef.current;
    const line = anchorRef.current;
    if (!box || !line || box.clientHeight === 0 || Date.now() < manualUntil.current) return;
    const top = line.offsetTop - box.clientHeight / 2 + line.clientHeight / 2;
    if (positionedLyric.current !== lyric) {
      box.scrollTop = top;
      positionedLyric.current = lyric;
    } else {
      box.scrollTo({ top, behavior: "smooth" });
    }
  }, [lyric, anchor]);

  return { boxRef, anchorRef, manualUntil, anchor, active };
}

function LyricView({
  lyric,
  posMs,
  focusedStage = false,
}: {
  lyric: Lyric | null;
  posMs: number;
  focusedStage?: boolean;
}) {
  const { boxRef, anchorRef, manualUntil, anchor, active } = useLyricPosition(lyric, posMs);
  const lines = lyric?.lines ?? [];
  const empty = lines.length === 0;
  return (
    <Focusable
      className={`dm-scroll${empty ? "" : " dm-lyrics-scroll"}`}
      onButtonDown={(evt) => {
        const b = evt?.detail?.button;
        const box = boxRef.current;
        if (!box) return;
        if (b === GamepadButton.DIR_UP) {
          // Let DIR_UP escape to the header Exit pill when already scrolled to the top.
          if (box.scrollTop <= 4) return;
          manualUntil.current = Date.now() + MANUAL_SCROLL_HOLD_MS;
          box.scrollBy({ top: -110 });
          evt.preventDefault?.();
          evt.stopPropagation?.();
        } else if (b === GamepadButton.DIR_DOWN) {
          if (box.scrollTop + box.clientHeight >= box.scrollHeight - 4) return;
          manualUntil.current = Date.now() + MANUAL_SCROLL_HOLD_MS;
          box.scrollBy({ top: 110 });
          evt.preventDefault?.();
          evt.stopPropagation?.();
        }
      }}
      ref={boxRef as never}
      aria-label={t("lyrics")}
      style={{
        flexGrow: 1,
        minWidth: 0,
        height: "100%",
        overflowY: "auto",
        scrollBehavior: "auto",
        position: "relative",
        display: empty ? "flex" : "block",
        padding: empty ? 0 : focusedStage ? "3.2rem 2rem" : "2.5rem 0.5rem",
        boxSizing: "border-box",
      }}
    >
      {!lyric ? (
        <div style={{ margin: "auto", color: "var(--md-on-surface-variant)" }}>{t("loading")}</div>
      ) : empty ? (
        <div style={{ margin: "auto", color: "var(--md-on-surface-variant)" }}>{t("noLyric")}</div>
      ) : (
        lines.map((line, i) => (
          <LyricRow
            key={i}
            line={line}
            active={i === active}
            anchor={i === anchor}
            anchorRef={anchorRef}
            wordByWord={lyric.word_by_word}
            posMs={i === active && lyric.word_by_word ? posMs : 0}
            centered={focusedStage}
          />
        ))
      )}
    </Focusable>
  );
}

const LyricRow = memo(function LyricRow({
  line,
  active,
  anchor,
  anchorRef,
  wordByWord,
  posMs,
  centered,
}: {
  line: LyricLine;
  active: boolean;
  anchor: boolean;
  anchorRef: RefObject<HTMLDivElement>;
  wordByWord: boolean;
  posMs: number;
  centered: boolean;
}) {
  return (
    <div
      ref={anchor ? anchorRef : undefined}
      aria-current={active ? "true" : undefined}
      style={{
        textAlign: centered ? "center" : "left",
        padding: centered ? "0.78rem 0.5rem" : "0.52rem 0.4rem",
        fontSize: centered ? (active ? "1.78em" : "1.16em") : active ? "1.24em" : "0.98em",
        fontWeight: active ? 700 : 400,
        lineHeight: 1.42,
        opacity: active ? 1 : centered ? 0.5 : 0.62,
        transition: "font-size 180ms ease-out, opacity 180ms ease-out",
      }}
    >
      <LineText line={line} active={active} wordByWord={wordByWord} posMs={posMs} />
      {line.tr && (
        <div
          style={{
            fontSize: centered ? "0.66em" : "0.78em",
            color: "var(--md-on-surface-variant)",
            marginTop: "0.22rem",
            fontWeight: 400,
          }}
        >
          {line.tr}
        </div>
      )}
    </div>
  );
});

function LineText({
  line,
  active,
  wordByWord,
  posMs,
}: {
  line: LyricLine;
  active: boolean;
  wordByWord: boolean;
  posMs: number;
}) {
  if (active && wordByWord && line.words?.length) {
    return (
      <span>
        {line.words.map((w, i) => (
          <span key={i} style={{ color: w.t_ms <= posMs ? "var(--md-accent)" : "var(--md-on-surface)" }}>
            {w.text}
          </span>
        ))}
      </span>
    );
  }
  return <span style={{ color: active ? "var(--md-accent)" : "var(--md-on-surface)" }}>{line.text}</span>;
}
