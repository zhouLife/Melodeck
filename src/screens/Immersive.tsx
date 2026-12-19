// Material You Dark Handheld Immersive Radio Player (Personal FM / QQ Smart Radio).

import { DialogButton, Focusable, Navigation } from "@decky/ui";
import { useEffect, useState } from "react";
import { FaHeart, FaPause, FaPlay, FaStepForward, FaTrash } from "react-icons/fa";

import { RadioKind, api, errorText } from "../api";
import { guard, reportError } from "../errors";
import { t, useLang } from "../i18n";
import { nextTrack, togglePlay, usePlayer } from "../player/usePlayer";
import { usePlaybackShortcuts } from "../ui/AppShell";
import { CoverArt } from "../ui/CoverArt";
import { useResolvedCover } from "../ui/localCover";
import { ThemeStyles, paletteStyle } from "../ui/styles";
import { PROVIDER_PALETTES, fmtTime, theme } from "../ui/theme";
import { usePlayingTick } from "../ui/usePlayingTick";

export const RADIO_ROUTE = "/music-radio";

let pending: { kind: RadioKind; title: string } = { kind: "qq_guess", title: "" };

export function openRadioPage(kind: RadioKind, title: string) {
  pending = { kind, title };
  Navigation.Navigate(RADIO_ROUTE);
}

export function RadioPage() {
  useLang();
  const shortcuts = usePlaybackShortcuts();
  const { kind, title } = pending;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const pb = await api.getPlayback();
        if (pb.queue_mode === "radio" && pb.radio_kind === kind) return;
        const r = await api.playRadio(kind);
        if (!alive) return;
        if (!r.ok) {
          setFailed(true);
          reportError(errorText(r.error || "provider_error"));
        }
      } catch (e) {
        if (alive) {
          setFailed(true);
          reportError(e instanceof Error ? e.message : String(e));
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [kind]);

  const palette =
    kind === "ncm_fm"
      ? PROVIDER_PALETTES.ncm
      : kind.startsWith("audius_")
        ? PROVIDER_PALETTES.audius
        : PROVIDER_PALETTES.qq;

  return (
    <Focusable
      className="dm-root"
      {...shortcuts}
      style={{
        ...paletteStyle(palette),
        height: "100%",
        boxSizing: "border-box",
        padding: "48px 1.5rem 44px",
        background: theme.bg,
        color: theme.text,
        display: "flex",
        overflow: "hidden",
      }}
    >
      <ThemeStyles />
      {failed ? (
        <div style={{ margin: "auto", color: theme.textDim }}>{t("unavailable")}</div>
      ) : (
        <Immersive title={title} trash={false} />
      )}
    </Focusable>
  );
}

export function Immersive({ title, trash }: { title: string; trash: boolean }) {
  const { current, playing, posSec, wallMs, queueMode } = usePlayer();
  const resolvedCover = useResolvedCover(current?.cover);
  const [liked, setLiked] = useState(false);
  const tickRef = usePlayingTick<HTMLDivElement>(playing, 1000);

  useEffect(() => {
    let alive = true;
    setLiked(false);
    if (current?.id) {
      api
        .likeState()
        .then((s) => alive && s.id === current.id && setLiked(s.liked))
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [current?.id]);

  const like = () =>
    guard(async () => {
      const want = !liked;
      const r = await api.likeCurrent(want);
      if (r.ok) setLiked(r.liked ?? want);
      else reportError(errorText(r.error || "provider_error"));
    });
  const forward = trash ? () => guard(() => api.fmTrash()) : nextTrack;

  if (queueMode !== "radio" || !current) {
    return <div style={{ margin: "auto", color: theme.textDim }}>{t("loading")}</div>;
  }

  const dur = current.duration || 0;
  const pos = Math.min(playing ? posSec + (Date.now() - wallMs) / 1000 : posSec, dur || Infinity);
  const pct = dur > 0 ? Math.max(0, Math.min(100, (pos / dur) * 100)) : 0;

  return (
    <Focusable
      ref={tickRef as never}
      onOptionsButton={like}
      onOptionsActionDescription={liked ? t("unlike") : t("like")}
      onSecondaryButton={forward}
      onSecondaryActionDescription={trash ? t("trash") : t("nextTrack")}
      style={{
        position: "relative",
        flexGrow: 1,
        minWidth: 0,
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: "0.85rem",
        borderRadius: theme.radiusLg,
        background: theme.surface1,
        border: `1px solid ${theme.outline}`,
        overflow: "hidden",
        padding: "1rem",
        boxSizing: "border-box",
      }}
    >
      {resolvedCover && (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: "-20%",
            backgroundImage: `url(${resolvedCover})`,
            backgroundSize: "cover",
            backgroundPosition: "center",
            filter: "blur(56px) saturate(1.4)",
            opacity: 0.24,
            pointerEvents: "none",
          }}
        />
      )}
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: 0,
          background: "radial-gradient(circle at 50% 35%, rgba(16, 19, 24, 0.35), rgba(16, 19, 24, 0.82) 78%)",
          pointerEvents: "none",
        }}
      />

      <div
        style={{
          position: "relative",
          zIndex: 1,
          padding: "0.22rem 0.85rem",
          borderRadius: theme.radiusPill,
          background: "var(--md-accent-container)",
          color: "var(--md-accent)",
          fontSize: "0.8em",
          fontWeight: 700,
        }}
      >
        {title}
      </div>

      <CoverArt
        src={current.cover}
        radius={22}
        style={{
          position: "relative",
          zIndex: 1,
          width: "min(33vh, 210px)",
          aspectRatio: "1",
          boxShadow: "0 18px 40px rgba(0, 0, 0, 0.5)",
        }}
      />

      <div style={{ position: "relative", zIndex: 1, textAlign: "center", maxWidth: "75%" }}>
        <div style={{ color: theme.text, fontSize: "1.28em", fontWeight: 700 }}>{current.name}</div>
        <div style={{ color: theme.textDim, fontSize: "0.92em", marginTop: "0.2rem" }}>
          {current.singer}
        </div>
      </div>

      <div style={{ position: "relative", zIndex: 1, width: "min(62%, 400px)" }}>
        <div className="dm-slider-track">
          <div className="dm-slider-fill" style={{ width: `${pct}%` }} />
        </div>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            color: theme.textDim,
            fontSize: "0.78em",
            fontVariantNumeric: "tabular-nums",
            marginTop: "0.3rem",
          }}
        >
          <span>{fmtTime(pos)}</span>
          <span>{fmtTime(dur)}</span>
        </div>
      </div>

      <Focusable style={{ position: "relative", zIndex: 1, display: "flex", alignItems: "center", gap: "0.85rem" }}>
        <OpBtn onClick={like} active={liked} activeColor="#ff6b6b" label={liked ? t("unlike") : t("like")}>
          <FaHeart />
        </OpBtn>
        <OpBtn onClick={togglePlay} autoFocus primary label={t("playPause")}>
          {playing ? <FaPause /> : <FaPlay />}
        </OpBtn>
        <OpBtn onClick={forward} label={trash ? t("trash") : t("nextTrack")}>
          {trash ? <FaTrash /> : <FaStepForward />}
        </OpBtn>
      </Focusable>
    </Focusable>
  );
}

function OpBtn({
  onClick,
  active,
  activeColor,
  primary = false,
  autoFocus = false,
  label,
  children,
}: {
  onClick: () => void;
  active?: boolean;
  activeColor?: string;
  primary?: boolean;
  autoFocus?: boolean;
  label?: string;
  children: React.ReactNode;
}) {
  return (
    <DialogButton
      className={`dm-interactive ${primary ? "dm-play-fab" : "dm-media-btn"}`}
      aria-label={label}
      onClick={onClick}
      {...(autoFocus ? ({ autoFocus: true } as object) : {})}
      style={{
        minWidth: 0,
        width: primary ? 56 : 44,
        height: primary ? 56 : 44,
        padding: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: primary ? "1.25em" : "1.1em",
        color: active && activeColor ? activeColor : undefined,
      }}
    >
      {children}
    </DialogButton>
  );
}
