// Standalone Audius App (zero login, open API, LRCLIB automatic synced lyrics).

import { t } from "../../i18n";
import { usePlayer } from "../../player/usePlayer";
import { LocalLibrary } from "../../screens/LocalLibrary";
import { NowPlaying } from "../../screens/NowPlaying";
import { Search } from "../../screens/Search";
import { AppShell } from "../../ui/AppShell";
import { PROVIDER_PALETTES } from "../../ui/theme";
import { AudiusExplore } from "./AudiusExplore";

export function AudiusApp() {
  const { current } = usePlayer();
  return (
    <AppShell
      name={t("audius")}
      accent={PROVIDER_PALETTES.audius.accent}
      tabs={[
        { id: "discover", title: t("discover"), content: <AudiusExplore /> },
        { id: "search", title: t("search"), content: <Search mode="audius" /> },
        { id: "local", title: t("localMusic"), content: <LocalLibrary /> },
        {
          id: "nowplaying",
          title: t("nowPlaying"),
          content: <NowPlaying />,
          focusTabFallback: !current,
        },
      ]}
    />
  );
}
