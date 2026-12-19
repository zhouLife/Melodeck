// Standalone Local Music App: works 100% offline with zero QQ/NCM account required.

import { t } from "../../i18n";
import { usePlayer } from "../../player/usePlayer";
import { LocalLibrary } from "../../screens/LocalLibrary";
import { NowPlaying } from "../../screens/NowPlaying";
import { AppShell } from "../../ui/AppShell";
import { PROVIDER_PALETTES } from "../../ui/theme";

export function LocalApp() {
  const { current } = usePlayer();
  return (
    <AppShell
      name={t("localMusic")}
      accent={PROVIDER_PALETTES.local.accent}
      showBrand={false}
      tabs={[
        { id: "library", title: t("localMusic"), content: <LocalLibrary /> },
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
