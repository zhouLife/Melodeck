// Radio Browser Explore Page: Curated Genre Packs + Top Global Live Stations + Region Charts.

import { api } from "../../api";
import { reportError } from "../../errors";
import { t } from "../../i18n";
import { playQueue } from "../../player/usePlayer";
import { openPlaylistDetail } from "../../screens/PlaylistDetail";
import { ToplistSection } from "../../ui/ToplistSection";
import { Grid, PlaylistCard, Section, SongCell } from "../../ui/cards";
import { theme } from "../../ui/theme";
import { useAsync } from "../../ui/useAsync";

export function RadioExplore() {
  const data = useAsync(
    () =>
      api.getRecommend().catch((e) => {
        reportError(e instanceof Error ? e.message : String(e));
        return { playlists: [], newsongs: [] };
      }),
    []
  );

  if (!data) {
    return <div style={{ margin: "auto", color: theme.textDim }}>{t("loading")}</div>;
  }

  const empty = data.playlists.length === 0 && data.newsongs.length === 0;

  return (
    <div
      className="dm-scroll"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "1.15rem",
        flexGrow: 1,
        minWidth: 0,
        minHeight: 0,
        overflowY: "auto",
        padding: "4px 6px 14px",
        boxSizing: "border-box",
      }}
    >
      {empty && <div style={{ color: theme.textDim }}>{t("unavailable")}</div>}

      {data.playlists.length > 0 && (
        <Section title={t("radioGenrePacks")}>
          <Grid cols={5}>
            {data.playlists.map((pl) => (
              <PlaylistCard key={pl.id} pl={pl} onActivate={() => openPlaylistDetail(pl)} />
            ))}
          </Grid>
        </Section>
      )}

      {data.newsongs.length > 0 && (
        <Section
          title={t("radioTopGlobal")}
          badge={
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.35em",
                padding: "0.14rem 0.55rem",
                borderRadius: theme.radiusPill,
                background: "color-mix(in oklab, var(--md-accent) 18%, transparent)",
                color: "var(--md-accent)",
                fontSize: "0.72em",
                fontWeight: 700,
              }}
            >
              ● {t("liveBadge")}
            </span>
          }
        >
          <Grid cols={2}>
            {data.newsongs.map((s, i) => (
              <SongCell key={s.mid} song={s} onActivate={() => playQueue(data.newsongs, i)} />
            ))}
          </Grid>
        </Section>
      )}

      <ToplistSection />
    </div>
  );
}
