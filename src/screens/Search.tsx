// Material You Dark Handheld Search Screen: instant debounced search + tactile trending pills.

import { Focusable, TextField } from "@decky/ui";
import { useEffect, useState } from "react";

import { HotKeyword, api } from "../api";
import { t } from "../i18n";
import { usePageAutoFocus } from "../ui/AppShell";
import { SecondaryTabs } from "../ui/SecondaryTabs";
import { AlbumGridView, ArtistGridView, PlaylistGridView, SongListView } from "../ui/assetViews";
import { theme } from "../ui/theme";
import { useAsync } from "../ui/useAsync";

const DEBOUNCE_MS = 600;

export function Search({ mode = "full" }: { mode?: "full" | "audius" | "radio" }) {
  const initialFocus = usePageAutoFocus();
  const [kw, setKw] = useState("");
  const [query, setQuery] = useState("");

  useEffect(() => {
    const id = setTimeout(() => setQuery(kw.trim()), DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [kw]);

  const pick = (word: string) => {
    setKw(word);
    setQuery(word);
  };

  const placeholder = mode === "radio" ? t("searchRadioPlaceholder") : t("searchPlaceholder");

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "0.9rem",
        flexGrow: 1,
        minWidth: 0,
        minHeight: 0,
      }}
    >
      <Focusable style={{ flexShrink: 0 }} autoFocus={initialFocus}>
        <TextField
          value={kw}
          onChange={(e) => setKw(e.target.value)}
          {...({ placeholder } as object)}
        />
      </Focusable>

      {query ? (
        mode === "radio" ? (
          <SongListView key={query} fetch={(offset) => api.searchSongs(query, offset)} />
        ) : (
          <SecondaryTabs
            key={query}
            tabs={[
              {
                id: "songs",
                title: t("catSongs"),
                content: <SongListView fetch={(offset) => api.searchSongs(query, offset)} />,
              },
              {
                id: "playlists",
                title: t("catPlaylists"),
                content: (
                  <PlaylistGridView
                    fetch={(offset) => api.searchPlaylists(query, offset)}
                    favoritable={mode === "full"}
                  />
                ),
              },
              ...(mode === "full"
                ? [
                    {
                      id: "albums",
                      title: t("catAlbums"),
                      content: <AlbumGridView fetch={(offset) => api.searchAlbums(query, offset)} />,
                    },
                  ]
                : []),
              {
                id: "artists",
                title: t("catArtists"),
                content: <ArtistGridView fetch={(offset) => api.searchArtists(query, offset)} />,
              },
            ]}
          />
        )
      ) : (
        <HotSearch onPick={pick} />
      )}
    </div>
  );
}

function HotSearch({ onPick }: { onPick: (kw: string) => void }) {
  const hot = useAsync(
    () =>
      api
        .searchHot()
        .then((r) => (r.ok ? (r.keywords ?? []) : []))
        .catch(() => []),
    []
  );

  if (!hot?.length) return null;
  return (
    <div className="dm-scroll" style={{ minHeight: 0, overflowY: "auto" }}>
      <div style={{ color: theme.text, fontSize: "0.92em", fontWeight: 700, marginBottom: "0.65rem" }}>
        {t("hotSearch")}
      </div>
      <Focusable style={{ display: "flex", flexWrap: "wrap", gap: "0.55rem" }}>
        {hot.map((keyword) => (
          <HotKeywordChip key={keyword.keyword} keyword={keyword} onPick={onPick} />
        ))}
      </Focusable>
    </div>
  );
}

function HotKeywordChip({
  keyword,
  onPick,
}: {
  keyword: HotKeyword;
  onPick: (keyword: string) => void;
}) {
  const label =
    keyword.label === "hot" ? t("hotTag") : keyword.label === "new" ? t("newTag") : null;

  return (
    <Focusable
      className="dm-interactive dm-chip"
      onActivate={() => onPick(keyword.keyword)}
      style={{
        padding: "0.35rem 0.95rem",
        fontSize: "0.88em",
        whiteSpace: "nowrap",
        display: "inline-flex",
        alignItems: "center",
        gap: "0.45em",
      }}
    >
      {label && (
        <span
          style={{
            padding: "0.05em 0.42em",
            borderRadius: theme.radiusPill,
            background: "var(--md-accent-container)",
            color: "var(--md-accent)",
            fontSize: "0.72em",
            fontWeight: 700,
            lineHeight: 1.4,
            flexShrink: 0,
          }}
        >
          {label}
        </span>
      )}
      {keyword.keyword}
    </Focusable>
  );
}
