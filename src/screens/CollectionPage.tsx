// Material You Dark Handheld Collection Detail Page (Playlist / Album / Artist / Toplist).

import { DialogButton, Focusable } from "@decky/ui";
import { FaPlay } from "react-icons/fa";

import { Song } from "../api";
import { t } from "../i18n";
import { playQueue } from "../player/usePlayer";
import { usePlaybackShortcuts } from "../ui/AppShell";
import { CoverArt } from "../ui/CoverArt";
import { SONG_ROW_GAP, SONG_ROW_HEIGHT, SongRows, songListStyle } from "../ui/SongRow";
import { ThemeStyles, paletteStyle } from "../ui/styles";
import { PROVIDER_PALETTES, theme } from "../ui/theme";
import { WindowedList } from "../ui/Windowed";

export function CollectionPage({
  cover,
  roundCover = false,
  title,
  subtitle,
  songs,
  empty = false,
  loadMore,
}: {
  cover: string;
  roundCover?: boolean;
  title: string;
  subtitle: string;
  songs: Song[] | null;
  empty?: boolean;
  loadMore?: () => void;
}) {
  const shortcuts = usePlaybackShortcuts();

  return (
    <Focusable
      className="dm-root"
      {...shortcuts}
      style={{
        ...paletteStyle(PROVIDER_PALETTES.local),
        height: "100%",
        boxSizing: "border-box",
        padding: "48px 1.5rem 44px",
        background: theme.bg,
        color: theme.text,
        display: "flex",
        flexDirection: "column",
        gap: "0.9rem",
        overflow: "hidden",
      }}
    >
      <ThemeStyles />
      {empty ? (
        <div style={{ margin: "auto", color: theme.textDim }}>{t("noResults")}</div>
      ) : (
        <>
          <div
            style={{
              display: "flex",
              gap: "1rem",
              alignItems: "center",
              flexShrink: 0,
              padding: "0.9rem 1rem",
              borderRadius: theme.radiusLg,
              background: theme.surface1,
              border: `1px solid ${theme.outline}`,
            }}
          >
            <CoverArt
              src={cover}
              size={88}
              radius={roundCover ? "50%" : 14}
              kind={roundCover ? "artist" : "album"}
            />
            <div style={{ minWidth: 0, flexGrow: 1 }}>
              <div style={{ color: theme.text, fontWeight: 700, fontSize: "1.2em", lineHeight: 1.25 }}>
                {title}
              </div>
              <div style={{ color: theme.textDim, fontSize: "0.86em", marginTop: "0.3rem" }}>
                {subtitle}
              </div>
            </div>
            <DialogButton
              className="dm-interactive dm-btn-primary"
              {...({ autoFocus: true } as object)}
              disabled={!songs?.length}
              onClick={() => songs?.length && playQueue(songs, 0)}
              style={{
                minWidth: 0,
                width: "auto",
                padding: "0.55rem 1.35rem",
                flexShrink: 0,
                display: "inline-flex",
                alignItems: "center",
                gap: "0.45rem",
              }}
            >
              <FaPlay style={{ fontSize: "0.85em" }} />
              <span>{t("playAll")}</span>
            </DialogButton>
          </div>

          {songs === null ? (
            <div style={{ margin: "auto", color: theme.textDim }}>{t("loading")}</div>
          ) : songs.length === 0 ? (
            <div style={{ margin: "auto", color: theme.textDim }}>{t("noResults")}</div>
          ) : (
            <WindowedList
              items={songs}
              itemHeight={SONG_ROW_HEIGHT}
              gap={SONG_ROW_GAP}
              onNearBottom={loadMore}
              renderItem={(song, index) => (
                <SongRows songs={[song]} queue={songs} startIndex={index} />
              )}
              style={songListStyle}
            />
          )}
        </>
      )}
    </Focusable>
  );
}
