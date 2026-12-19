import { Focusable, GamepadButton, Navigation } from "@decky/ui";
import { useEffect, useState } from "react";
import {
  FaBroadcastTower,
  FaCompactDisc,
  FaFolderOpen,
  FaHeadphones,
  FaMusic,
  FaWaveSquare,
} from "react-icons/fa";

import { Provider, api } from "./api";
import { AudiusApp } from "./apps/audius/AudiusApp";
import { LocalApp } from "./apps/local/LocalApp";
import { NCMApp } from "./apps/ncm/NCMApp";
import { QQApp } from "./apps/qq/QQApp";
import { RadioApp } from "./apps/radio/RadioApp";
import { ErrorBanner } from "./ErrorBanner";
import { LANG_PREFS, langOptionLabel, setLangPref, t, useLang } from "./i18n";
import { announceProvider, onProviderChanged } from "./providerChange";
import { STYLE_PRESETS, resolveUiVars, useUiStyle } from "./ui/appearance";
import { ThemeStyles } from "./ui/styles";
import { tapActivate } from "./ui/tapActivate";
import { PROVIDER_PALETTES, theme } from "./ui/theme";

export const ROUTE = "/music";

export function Page() {
  const { pref: langPref } = useLang();
  const [provider, setProvider] = useState<Provider | undefined>(undefined);
  const uiStyle = useUiStyle();

  useEffect(() => {
    let changed = false;
    const off = onProviderChanged((p) => {
      changed = true;
      setProvider(p);
    });
    api
      .getProvider()
      .then((st) => changed || setProvider(st.provider))
      .catch(() => changed || setProvider(null));
    return off;
  }, []);

  const palette =
    provider === "qq"
      ? PROVIDER_PALETTES.qq
      : provider === "ncm"
        ? PROVIDER_PALETTES.ncm
        : provider === "audius"
          ? PROVIDER_PALETTES.audius
          : provider === "radio"
            ? PROVIDER_PALETTES.radio
            : PROVIDER_PALETTES.local;

  const quickPick = async (next: Exclude<Provider, null>) => {
    try {
      await api.setProvider(next);
      announceProvider(next);
      setProvider(next);
      if (next !== "local" && next !== "audius" && next !== "radio") {
        const st = await api.getProvider();
        if (!st.loggedIn) Navigation.OpenQuickAccessMenu();
      }
    } catch {
      Navigation.OpenQuickAccessMenu();
    }
  };

  const styleTokens = STYLE_PRESETS[uiStyle];
  const resolvedAccent = styleTokens.accentOverride ?? palette.accent;

  return (
    <div
      className="dm-root"
      data-style={uiStyle}
      style={{
        ...resolveUiVars(uiStyle, provider ?? null),
        height: "100%",
        boxSizing: "border-box",
        padding: "48px 1.5rem 44px",
        background:
          uiStyle === "oled"
            ? styleTokens.bg
            : `radial-gradient(ellipse 70% 45% at 50% -10%, color-mix(in oklab, ${resolvedAccent} 14%, transparent), transparent), ${styleTokens.bg}`,
        color: styleTokens.text,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
      }}
    >
      <ThemeStyles />
      <ErrorBanner scope="page" />
      <div
        className={uiStyle === "oled" ? "dm-oled-shift" : undefined}
        style={{ flexGrow: 1, minHeight: 0, display: "flex" }}
      >
        {provider === undefined ? (
          <div style={{ margin: "auto", color: theme.textDim }}>{t("loading")}</div>
        ) : provider === "local" ? (
          <LocalApp />
        ) : provider === "audius" ? (
          <AudiusApp />
        ) : provider === "radio" ? (
          <RadioApp />
        ) : provider === "qq" ? (
          <QQApp />
        ) : provider === "ncm" ? (
          <NCMApp />
        ) : (
          <div
            style={{
              margin: "auto",
              width: "min(760px, 100%)",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: "1rem",
            }}
          >
            <div style={{ textAlign: "center" }}>
              <div
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: 16,
                  margin: "0 auto 0.5rem",
                  background: "var(--md-accent-container)",
                  color: "var(--md-accent)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: "1.35em",
                }}
              >
                <FaHeadphones />
              </div>
              <div style={{ fontSize: "1.28em", fontWeight: 700, color: theme.text }}>
                Melodeck
              </div>
              <div style={{ fontSize: "0.86em", color: theme.textDim, marginTop: "0.2rem" }}>
                {t("sourcePickerHint")}
              </div>
              <Focusable
                className="dm-interactive dm-chip"
                {...tapActivate(() => {
                  const idx = LANG_PREFS.indexOf(langPref);
                  setLangPref(LANG_PREFS[(idx + 1) % LANG_PREFS.length]);
                })}
                {...{
                  onGamepadDirection: (evt: { detail?: { button?: number } }) => {
                    const b = evt?.detail?.button;
                    const idx = LANG_PREFS.indexOf(langPref);
                    if (b === GamepadButton.DIR_LEFT) {
                      setLangPref(LANG_PREFS[(idx - 1 + LANG_PREFS.length) % LANG_PREFS.length]);
                    } else if (b === GamepadButton.DIR_RIGHT) {
                      setLangPref(LANG_PREFS[(idx + 1) % LANG_PREFS.length]);
                    } else {
                      return false;
                    }
                    return true;
                  },
                }}
                style={{
                  marginTop: "0.55rem",
                  display: "inline-flex",
                  alignItems: "center",
                  padding: "0.28rem 0.78rem",
                  borderRadius: theme.radiusPill,
                  fontSize: "0.78em",
                  color: theme.text,
                  background: theme.surface2,
                }}
              >
                {langOptionLabel(langPref)}
              </Focusable>
            </div>

            <Focusable
              flow-children="row"
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                gap: "0.75rem",
                width: "100%",
              }}
            >
              {(
                [
                  {
                    id: "local" as const,
                    title: t("localMusic"),
                    desc: t("localDesc"),
                    icon: <FaFolderOpen />,
                    accent: PROVIDER_PALETTES.local.accent,
                  },
                  {
                    id: "audius" as const,
                    title: t("audius"),
                    desc: t("audiusDesc"),
                    icon: <FaWaveSquare />,
                    accent: PROVIDER_PALETTES.audius.accent,
                  },
                  {
                    id: "radio" as const,
                    title: t("radio"),
                    desc: t("radioDesc"),
                    icon: <FaBroadcastTower />,
                    accent: PROVIDER_PALETTES.radio.accent,
                  },
                  {
                    id: "qq" as const,
                    title: t("qq"),
                    desc: t("qqDesc"),
                    icon: <FaMusic />,
                    accent: PROVIDER_PALETTES.qq.accent,
                  },
                  {
                    id: "ncm" as const,
                    title: t("ncm"),
                    desc: t("ncmDesc"),
                    icon: <FaCompactDisc />,
                    accent: PROVIDER_PALETTES.ncm.accent,
                  },
                ] as const
              ).map((item, i) => (
                <Focusable
                  key={item.id}
                  className="dm-interactive dm-card"
                  autoFocus={i === 0}
                  {...tapActivate(() => void quickPick(item.id))}
                  style={{
                    padding: "0.9rem 0.9rem",
                    display: "flex",
                    flexDirection: "column",
                    gap: "0.5rem",
                    background: `radial-gradient(circle 160px at 100% 0%, color-mix(in oklab, ${item.accent} 18%, transparent), transparent), ${theme.surface1}`,
                  }}
                >
                  <div
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 12,
                      background: `color-mix(in oklab, ${item.accent} 18%, ${theme.surface3})`,
                      color: item.accent,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: "1.08em",
                    }}
                  >
                    {item.icon}
                  </div>
                  <div style={{ fontWeight: 700, fontSize: "0.96em", color: theme.text }}>
                    {item.title}
                  </div>
                  <div style={{ fontSize: "0.76em", color: theme.textDim, lineHeight: 1.38 }}>
                    {item.desc}
                  </div>
                </Focusable>
              ))}
            </Focusable>
          </div>
        )}
      </div>
    </div>
  );
}
