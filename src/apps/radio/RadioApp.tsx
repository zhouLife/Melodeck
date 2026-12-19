// Standalone Global Radio App (Radio Browser open directory, zero login).

import { t } from "../../i18n";
import { usePlayer } from "../../player/usePlayer";
import { LocalLibrary } from "../../screens/LocalLibrary";
import { NowPlaying } from "../../screens/NowPlaying";
import { Search } from "../../screens/Search";
import { AppShell } from "../../ui/AppShell";
import { PROVIDER_PALETTES } from "../../ui/theme";
import { RadioExplore } from "./RadioExplore";

export function RadioApp() {
  const { current } = usePlayer();
  return (
    <AppShell
      name={t("radio")}
      accent={PROVIDER_PALETTES.radio.accent}
      tabs={[
        { id: "stations", title: t("radioStations"), content: <RadioExplore /> },
        { id: "search", title: t("search"), content: <Search mode="radio" /> },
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
