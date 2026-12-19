// Material You Dark Handheld SongRow: generous 68px touch/gamepad target, live playing state, crisp typography.

import { Focusable } from "@decky/ui";

import { Song } from "../api";
import { t } from "../i18n";
import { playQueue, usePlayer } from "../player/usePlayer";
import { EqBars } from "./AppShell";
import { CoverArt } from "./CoverArt";
import { openSongMenu } from "./songMenu";
import { tapActivate } from "./tapActivate";
import { fmtTime, theme } from "./theme";

export const SONG_ROW_HEIGHT = 68;
export const SONG_ROW_GAP = 6;
export const songListStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  flexGrow: 1,
  minHeight: 0,
  overflowY: "auto",
  padding: "4px 4px 10px",
  boxSizing: "border-box",
};

export function SongRows({
  songs,
  queue = songs,
  startIndex = 0,
}: {
  songs: Song[];
  queue?: Song[];
  startIndex?: number;
}) {
  return (
    <>
      {songs.map((s, i) => (
        <SongRow
          key={`${s.mid}-${startIndex + i}`}
          song={s}
          onClick={() => playQueue(queue, startIndex + i)}
          onMenu={() => openSongMenu(s)}
        />
      ))}
    </>
  );
}

export function SongRow({
  song,
  onClick,
  onMenu,
}: {
  song: Song;
  onClick: () => void;
  onMenu?: () => void;
}) {
  const { current, playing } = usePlayer();
  const isCurrent = !!current && current.id === song.mid;

  return (
    <Focusable
      className="dm-interactive dm-row"
      data-playing={isCurrent ? "true" : "false"}
      {...tapActivate(onClick)}
      onSecondaryButton={onMenu}
      onSecondaryActionDescription={onMenu ? t("moreActions") : undefined}
      style={{
        display: "flex",
        alignItems: "center",
        gap: "0.85rem",
        padding: "0.55rem 0.85rem",
        minHeight: SONG_ROW_HEIGHT,
        boxSizing: "border-box",
      }}
    >
      <div style={{ position: "relative", flexShrink: 0 }}>
        <CoverArt src={song.cover} size={48} radius={10} />
        {isCurrent && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              borderRadius: 10,
              background: "rgba(16, 19, 24, 0.58)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <EqBars playing={playing} color="var(--md-accent)" />
          </div>
        )}
      </div>

      <div style={{ flexGrow: 1, minWidth: 0 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.45rem",
            overflow: "hidden",
            whiteSpace: "nowrap",
            textOverflow: "ellipsis",
          }}
        >
          <span
            style={{
              color: isCurrent ? "var(--md-accent)" : theme.text,
              fontWeight: isCurrent ? 700 : 600,
              fontSize: "0.96em",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {song.name}
          </span>
          {song.vip && (
            <span
              style={{
                flexShrink: 0,
                fontSize: "0.66em",
                fontWeight: 700,
                lineHeight: 1.2,
                padding: "0.14em 0.48em",
                borderRadius: theme.radiusPill,
                color: "#6dd58c",
                background: "rgba(109, 213, 140, 0.14)",
                border: "1px solid rgba(109, 213, 140, 0.45)",
              }}
            >
              VIP
            </span>
          )}
        </div>
        <div
          style={{
            color: theme.textDim,
            fontSize: "0.82em",
            marginTop: "0.15rem",
            overflow: "hidden",
            whiteSpace: "nowrap",
            textOverflow: "ellipsis",
          }}
        >
          {song.singer || t("localUnknownArtist")}
          {song.album ? ` · ${song.album}` : ""}
        </div>
      </div>

      {song.mid.startsWith("radio:") ? (
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "0.3em",
            fontSize: "0.7em",
            fontWeight: 700,
            padding: "0.18rem 0.55rem",
            borderRadius: theme.radiusPill,
            background: isCurrent
              ? "var(--md-accent)"
              : "color-mix(in oklab, var(--md-accent) 18%, transparent)",
            color: isCurrent ? "var(--md-on-accent)" : "var(--md-accent)",
            flexShrink: 0,
          }}
        >
          ● {t("liveBadge")}
        </span>
      ) : (
        <div
          style={{
            color: isCurrent ? "var(--md-accent)" : theme.textDim,
            fontSize: "0.84em",
            fontWeight: isCurrent ? 600 : 400,
            fontVariantNumeric: "tabular-nums",
            flexShrink: 0,
          }}
        >
          {song.duration > 0 ? fmtTime(song.duration) : "—"}
        </div>
      )}
    </Focusable>
  );
}
