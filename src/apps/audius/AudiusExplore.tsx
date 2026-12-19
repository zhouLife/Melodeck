// Audius Discover Page: Trending/Lo-Fi Radio HeroCards + Trending Playlists + Trending Tracks + Genre Charts.

import { Focusable } from "@decky/ui";
import { FaBolt, FaHeadphones } from "react-icons/fa";

import { api } from "../../api";
import { reportError } from "../../errors";
import { t } from "../../i18n";
import { playQueue } from "../../player/usePlayer";
import { openRadioPage } from "../../screens/Immersive";
import { openPlaylistDetail } from "../../screens/PlaylistDetail";
import { usePageAutoFocus } from "../../ui/AppShell";
import { ToplistSection } from "../../ui/ToplistSection";
import { Grid, HeroCard, PlaylistCard, Section, SongCell } from "../../ui/cards";
import { PROVIDER_PALETTES, theme } from "../../ui/theme";
import { useAsync } from "../../ui/useAsync";

const AUDIUS_ACCENT = PROVIDER_PALETTES.audius.accent;

export function AudiusExplore() {
  const initialFocus = usePageAutoFocus();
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
      <Section title={t("smartRadio")}>
        <Focusable flow-children="row" style={{ display: "flex", gap: "0.75rem" }}>
          <HeroCard
            title={t("audiusTrendingRadio")}
            subtitle={t("audiusTrendingDesc")}
            icon={<FaBolt />}
            accent={AUDIUS_ACCENT}
            onActivate={() => openRadioPage("audius_trending", t("audiusTrendingRadio"))}
            initialFocus={initialFocus}
          />
          <HeroCard
            title={t("audiusLofiRadio")}
            subtitle={t("audiusLofiDesc")}
            icon={<FaHeadphones />}
            accent={AUDIUS_ACCENT}
            onActivate={() => openRadioPage("audius_lofi", t("audiusLofiRadio"))}
          />
        </Focusable>
      </Section>

      {empty && <div style={{ color: theme.textDim }}>{t("unavailable")}</div>}

      {data.playlists.length > 0 && (
        <Section title={t("recPlaylists")}>
          <Grid cols={5}>
            {data.playlists.map((pl) => (
              <PlaylistCard key={pl.id} pl={pl} onActivate={() => openPlaylistDetail(pl)} />
            ))}
          </Grid>
        </Section>
      )}

      {data.newsongs.length > 0 && (
        <Section title={t("hotSongs")}>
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
