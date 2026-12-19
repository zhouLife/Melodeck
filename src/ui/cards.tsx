// Material You Dark Handheld content primitives: Section, Grid, HeroCard, PlaylistCard, SongCell, AlbumCard, ArtistCard.
// Optimized for Steam Deck 7-inch screen legibility, generous tap/focus targets, and clear D-pad focus rings.

import { Focusable, NavEntryPositionPreferences } from "@decky/ui";
import { CSSProperties, ReactNode } from "react";
import { FaPlay } from "react-icons/fa";

import { Album, Artist, Playlist, Song } from "../api";
import { fmtCount, t } from "../i18n";
import { CoverArt } from "./CoverArt";
import { tapActivate } from "./tapActivate";
import { theme } from "./theme";

export function Section({
  title,
  badge,
  children,
}: {
  title: string;
  badge?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
        <div
          style={{
            color: theme.text,
            fontSize: "0.95em",
            fontWeight: 700,
            letterSpacing: "0.01em",
          }}
        >
          {title}
        </div>
        {badge}
      </div>
      {children}
    </div>
  );
}

export function Grid({
  cols,
  children,
  style,
}: {
  cols: number;
  children: ReactNode;
  style?: CSSProperties;
}) {
  return (
    <Focusable
      navEntryPreferPosition={NavEntryPositionPreferences.MAINTAIN_X}
      style={{
        display: "grid",
        gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
        gap: "0.75rem",
        ...style,
      }}
    >
      {children}
    </Focusable>
  );
}

// Expressive Material You HeroCard: tonal container with soft icon badge, dynamic accent glow, and clear hierarchy.
export function HeroCard({
  title,
  subtitle,
  icon,
  accent,
  onActivate,
  disabled,
  initialFocus,
}: {
  title: string;
  subtitle: string;
  icon: ReactNode;
  accent: string;
  onActivate?: () => void;
  disabled?: boolean;
  initialFocus?: boolean;
}) {
  return (
    <Focusable
      className="dm-interactive dm-hero"
      {...tapActivate(disabled ? undefined : onActivate)}
      autoFocus={initialFocus}
      style={{
        flex: 1,
        position: "relative",
        overflow: "hidden",
        display: "flex",
        alignItems: "center",
        gap: "0.95rem",
        padding: "1rem 1.2rem",
        background: `radial-gradient(circle 220px at 96% 50%, color-mix(in oklab, ${accent} 26%, transparent), transparent), linear-gradient(135deg, ${theme.surface2}, ${theme.surface1})`,
        opacity: disabled ? 0.45 : 1,
        minHeight: 88,
      }}
    >
      <div
        style={{
          width: 48,
          height: 48,
          borderRadius: 15,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
          background: `color-mix(in oklab, ${accent} 20%, ${theme.surface3})`,
          color: accent,
          fontSize: "1.35em",
          border: `1px solid color-mix(in oklab, ${accent} 34%, transparent)`,
        }}
      >
        {icon}
      </div>
      <div style={{ position: "relative", minWidth: 0, flexGrow: 1, paddingRight: "2.2rem" }}>
        <div
          style={{
            color: theme.text,
            fontWeight: 700,
            fontSize: "1.1em",
            lineHeight: 1.25,
          }}
        >
          {title}
        </div>
        <div
          style={{
            color: theme.textDim,
            fontSize: "0.84em",
            marginTop: "0.2rem",
            lineHeight: 1.35,
          }}
        >
          {subtitle}
        </div>
      </div>
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          right: "-0.12em",
          top: "50%",
          transform: "translateY(-50%)",
          fontSize: "4.4em",
          lineHeight: 1,
          color: accent,
          opacity: 0.12,
          pointerEvents: "none",
        }}
      >
        {icon}
      </div>
    </Focusable>
  );
}

export function PlaylistCard({
  pl,
  onActivate,
  onMenu,
}: {
  pl: Playlist;
  onActivate: () => void;
  onMenu?: () => void;
}) {
  return (
    <Focusable
      className="dm-interactive dm-card"
      {...tapActivate(onActivate)}
      onSecondaryButton={onMenu}
      onSecondaryActionDescription={onMenu ? t("moreActions") : undefined}
      style={{
        padding: "0.5rem",
        display: "flex",
        flexDirection: "column",
        gap: "0.45rem",
      }}
    >
      <div style={{ position: "relative" }}>
        <CoverArt src={pl.cover} radius={11} kind="music" />
        {pl.play_count > 0 && (
          <span
            style={{
              position: "absolute",
              top: 6,
              right: 6,
              display: "inline-flex",
              alignItems: "center",
              gap: "0.25em",
              padding: "0.18em 0.5em",
              borderRadius: theme.radiusPill,
              background: "rgba(16, 19, 24, 0.78)",
              backdropFilter: "blur(8px)",
              color: theme.text,
              fontSize: "0.68em",
              fontWeight: 600,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            <FaPlay style={{ fontSize: "0.75em" }} />
            {fmtCount(pl.play_count)}
          </span>
        )}
      </div>
      <div
        style={{
          color: theme.text,
          fontSize: "0.85em",
          fontWeight: 600,
          lineHeight: 1.32,
          padding: "0 0.15rem",
          display: "-webkit-box",
          WebkitLineClamp: 2,
          WebkitBoxOrient: "vertical",
          overflow: "hidden",
        }}
      >
        {pl.name}
      </div>
    </Focusable>
  );
}

// Handheld-optimized song card (paired in 2-col grids so titles remain crisp on 7" screens)
export function SongCell({ song, onActivate }: { song: Song; onActivate: () => void }) {
  return (
    <Focusable
      className="dm-interactive dm-card"
      {...tapActivate(onActivate)}
      style={{
        display: "flex",
        alignItems: "center",
        gap: "0.75rem",
        padding: "0.5rem 0.65rem",
      }}
    >
      <CoverArt src={song.cover} size={52} radius={10} />
      <div style={{ minWidth: 0, flexGrow: 1 }}>
        <div
          style={{
            color: theme.text,
            fontSize: "0.92em",
            fontWeight: 600,
            overflow: "hidden",
            whiteSpace: "nowrap",
            textOverflow: "ellipsis",
          }}
        >
          {song.name}
        </div>
        <div
          style={{
            color: theme.textDim,
            fontSize: "0.8em",
            marginTop: "0.18rem",
            overflow: "hidden",
            whiteSpace: "nowrap",
            textOverflow: "ellipsis",
          }}
        >
          {song.singer || song.album || t("localUnknownArtist")}
        </div>
      </div>
    </Focusable>
  );
}

export function AlbumCard({ album, onActivate }: { album: Album; onActivate: () => void }) {
  return (
    <Focusable
      className="dm-interactive dm-card"
      {...tapActivate(onActivate)}
      style={{
        padding: "0.5rem",
        display: "flex",
        flexDirection: "column",
        gap: "0.4rem",
      }}
    >
      <CoverArt src={album.cover} radius={11} kind="album" />
      <div
        style={{
          color: theme.text,
          fontSize: "0.85em",
          fontWeight: 600,
          lineHeight: 1.3,
          padding: "0 0.1rem",
          display: "-webkit-box",
          WebkitLineClamp: 2,
          WebkitBoxOrient: "vertical",
          overflow: "hidden",
        }}
      >
        {album.name}
      </div>
      <div
        style={{
          color: theme.textDim,
          fontSize: "0.76em",
          padding: "0 0.1rem",
          overflow: "hidden",
          whiteSpace: "nowrap",
          textOverflow: "ellipsis",
        }}
      >
        {album.artist}
      </div>
    </Focusable>
  );
}

export function ArtistCard({ artist, onActivate }: { artist: Artist; onActivate: () => void }) {
  return (
    <Focusable
      className="dm-interactive dm-card"
      {...tapActivate(onActivate)}
      style={{
        textAlign: "center",
        padding: "0.65rem 0.5rem",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: "0.45rem",
      }}
    >
      <CoverArt src={artist.avatar} radius="50%" kind="artist" />
      <div
        style={{
          color: theme.text,
          fontSize: "0.86em",
          fontWeight: 600,
          width: "100%",
          overflow: "hidden",
          whiteSpace: "nowrap",
          textOverflow: "ellipsis",
        }}
      >
        {artist.name}
      </div>
    </Focusable>
  );
}
