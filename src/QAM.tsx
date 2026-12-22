import { toaster } from "@decky/api";
import {
  ButtonItem,
  DialogButton,
  DropdownItem,
  Focusable,
  GamepadButton,
  Navigation,
  PanelSection,
  PanelSectionRow,
  ToggleField,
} from "@decky/ui";
import {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  TouchEvent as ReactTouchEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  FaBroadcastTower,
  FaCompactDisc,
  FaExpandAlt,
  FaFolderOpen,
  FaMusic,
  FaPause,
  FaPlay,
  FaStepBackward,
  FaStepForward,
  FaVolumeMute,
  FaVolumeUp,
  FaWaveSquare,
} from "react-icons/fa";

import {
  Account,
  LoginStatus,
  LoginType,
  Provider,
  QUALITIES,
  Quality,
  api,
  errorText,
  onLogin,
  onProvider,
  vipText,
} from "./api";
import { ErrorBanner } from "./ErrorBanner";
import { guard, reportError } from "./errors";
import { Footer } from "./Footer";
import { LANG_PREFS, LangPref, langOptionLabel, setLangPref, t, useLang } from "./i18n";
import { overlayPosLabel } from "./locales/localGuide";
import { ROUTE } from "./Page";
import { nextTrack, prevTrack, setVolume, togglePlay, usePlayer } from "./player/usePlayer";
import { announceProvider } from "./providerChange";
import { setProviderSelected } from "./steamMenu";
import { CoverArt } from "./ui/CoverArt";
import {
  OverlayPosition,
  UI_STYLES,
  UiStyle,
  resolveUiVars,
  setGameLyricsEnabled,
  setGameLyricsPosition,
  setUiStyle,
  useGameLyricsConfig,
  useUiStyle,
} from "./ui/appearance";
import { ThemeStyles } from "./ui/styles";
import { tapActivate } from "./ui/tapActivate";
import { PROVIDER_PALETTES, fmtTime, theme } from "./ui/theme";
import { usePlayingTick } from "./ui/usePlayingTick";

type View = "loading" | "pick" | "qqmethod" | "qr" | "account";

const TERMINAL: LoginStatus[] = [LoginStatus.Timeout, LoginStatus.Refuse, LoginStatus.Error];

const S = {
  view: "loading" as View,
  provider: null as Provider,
  account: null as Account | null,
  qr: null as string | null,
  status: "",
  primed: false,
  cacheSize: null as number | null,
  quality: null as Quality | null,
};

const qamListeners = new Set<() => void>();
let primingPromise: Promise<void> | null = null;
const QAM_LOAD_TIMEOUT_MS = 6000;

function notifyQam() {
  for (const fn of [...qamListeners]) {
    try {
      fn();
    } catch {
      /* ignore */
    }
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function loginStatusText(status: string): string {
  return t(("login" + status.charAt(0).toUpperCase() + status.slice(1)) as any) || status;
}

function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

// Compact Material You Mini Player inside the Steam Deck Quick Access Menu drawer
function QamMiniPlayer() {
  const { current, playing, posSec, wallMs, queueMode, volume } = usePlayer();
  const tickRef = usePlayingTick<HTMLDivElement>(playing, 1000);
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const lastNonZeroRef = useRef(volume > 0 ? volume : 0.8);

  if (!current || !current.name) return null;

  const dur = current.duration || 0;
  const isLive = current.id.startsWith("radio:");
  const pos = Math.min(playing ? posSec + (Date.now() - wallMs) / 1000 : posSec, dur || Infinity);
  const pct = isLive ? 100 : dur > 0 ? Math.max(0, Math.min(100, (pos / dur) * 100)) : 0;
  const clampedVol = Math.max(0, Math.min(1, volume));
  const volPct = Math.round(clampedVol * 100);
  const muted = volPct === 0;
  if (clampedVol > 0) lastNonZeroRef.current = clampedVol;

  const applyClientX = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const next = Math.round(ratio * 100) / 100;
    if (next > 0) lastNonZeroRef.current = next;
    setVolume(next);
  };

  const toggleMute = () => {
    if (muted) setVolume(lastNonZeroRef.current > 0 ? lastNonZeroRef.current : 0.8);
    else {
      lastNonZeroRef.current = clampedVol;
      setVolume(0);
    }
  };

  return (
    <PanelSection title={playing ? t("qamMiniPlaying") : t("qamMiniPaused")}>
      <PanelSectionRow>
        <div ref={tickRef} className="dm-qam-card" style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
            <CoverArt src={current.cover} size={46} radius={10} />
            <div style={{ minWidth: 0, flexGrow: 1 }}>
              <div
                style={{
                  color: theme.text,
                  fontWeight: 700,
                  fontSize: "0.9em",
                  overflow: "hidden",
                  whiteSpace: "nowrap",
                  textOverflow: "ellipsis",
                }}
              >
                {current.name}
              </div>
              <div
                style={{
                  color: theme.textDim,
                  fontSize: "0.78em",
                  marginTop: "0.12rem",
                  overflow: "hidden",
                  whiteSpace: "nowrap",
                  textOverflow: "ellipsis",
                }}
              >
                {current.singer || t("localUnknownArtist")}
              </div>
            </div>
          </div>

          <div>
            <div style={{ height: 4, borderRadius: 99, background: "rgba(232,236,244,0.14)", overflow: "hidden" }}>
              <div style={{ width: `${pct}%`, height: "100%", background: "var(--md-accent)", borderRadius: 99 }} />
            </div>
            {isLive ? (
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontSize: "0.7em",
                  color: "var(--md-accent)",
                  fontWeight: 700,
                  marginTop: "0.2rem",
                }}
              >
                <span>● {t("liveBadge")}</span>
                <span style={{ color: theme.textDim, fontWeight: 500, fontVariantNumeric: "tabular-nums" }}>
                  {fmtTime(pos)}
                </span>
              </div>
            ) : (
              dur > 0 && (
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: "0.7em",
                    color: theme.textDim,
                    fontVariantNumeric: "tabular-nums",
                    marginTop: "0.2rem",
                  }}
                >
                  <span>{fmtTime(pos)}</span>
                  <span>{fmtTime(dur)}</span>
                </div>
              )
            )}
          </div>

          <Focusable
            flow-children="row"
            style={{ display: "flex", alignItems: "center", justifyContent: "space-around", gap: "0.35rem", padding: "2px 0" }}
          >
            {queueMode !== "radio" && (
              <DialogButton
                className="dm-interactive dm-media-btn"
                aria-label="Previous"
                onClick={prevTrack}
                style={{ minWidth: 0, width: 38, height: 38, padding: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: "1.02em" }}
              >
                <FaStepBackward />
              </DialogButton>
            )}
            <DialogButton
              className="dm-interactive dm-play-fab"
              aria-label={t("playPause")}
              onClick={togglePlay}
              style={{ minWidth: 0, width: 44, height: 44, padding: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: "1.05em" }}
            >
              {playing ? <FaPause /> : <FaPlay />}
            </DialogButton>
            <DialogButton
              className="dm-interactive dm-media-btn"
              aria-label={t("nextTrack")}
              onClick={nextTrack}
              style={{ minWidth: 0, width: 38, height: 38, padding: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: "1.02em" }}
            >
              <FaStepForward />
            </DialogButton>
            <DialogButton
              className="dm-interactive dm-media-btn"
              aria-label={t("openPlayer")}
              onClick={() => {
                Navigation.Navigate(ROUTE);
                Navigation.CloseSideMenus();
              }}
              style={{ minWidth: 0, width: 38, height: 38, padding: 0, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, fontSize: "0.95em" }}
            >
              <FaExpandAlt />
            </DialogButton>
          </Focusable>

          {/* In-game music mix volume slider right in QAM (speaker toggles mute, track drags 0–100%, D-pad ±5%) */}
          <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", padding: "0.2rem 0.1rem 0" }}>
            <Focusable
              className="dm-interactive dm-media-btn"
              aria-label={t("volume")}
              {...tapActivate(toggleMute)}
              style={{
                width: 24,
                height: 24,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                borderRadius: "50%",
                cursor: "pointer",
                flexShrink: 0,
              }}
            >
              {muted ? (
                <FaVolumeMute style={{ color: theme.textMuted, fontSize: "0.82em" }} />
              ) : (
                <FaVolumeUp style={{ color: theme.textDim, fontSize: "0.82em" }} />
              )}
            </Focusable>
            <Focusable
              className="dm-interactive dm-slider dm-slider-compact"
              aria-label={`${t("volume")} ${volPct}%`}
              onActivate={() => {}}
              {...{
                onGamepadDirection: (evt: { detail?: { button?: number } }) => {
                  const b = evt?.detail?.button;
                  if (b === GamepadButton.DIR_LEFT)
                    setVolume(Math.max(0, Math.round((clampedVol - 0.05) * 100) / 100));
                  else if (b === GamepadButton.DIR_RIGHT)
                    setVolume(Math.min(1, Math.round((clampedVol + 0.05) * 100) / 100));
                  else return false;
                  return true;
                },
              }}
              style={{ flexGrow: 1, minWidth: 0, padding: "0.25rem 0" }}
            >
              <div
                ref={trackRef}
                onPointerDown={(e: ReactPointerEvent<HTMLDivElement>) => {
                  e.stopPropagation();
                  draggingRef.current = true;
                  e.currentTarget.setPointerCapture?.(e.pointerId);
                  applyClientX(e.clientX);
                }}
                onPointerMove={(e: ReactPointerEvent<HTMLDivElement>) => {
                  if (!draggingRef.current) return;
                  e.stopPropagation();
                  applyClientX(e.clientX);
                }}
                onPointerUp={(e: ReactPointerEvent<HTMLDivElement>) => {
                  if (!draggingRef.current) return;
                  e.stopPropagation();
                  draggingRef.current = false;
                }}
                onPointerCancel={() => {
                  draggingRef.current = false;
                }}
                onTouchStart={(e: ReactTouchEvent<HTMLDivElement>) => {
                  if (e.touches.length === 0) return;
                  e.stopPropagation();
                  draggingRef.current = true;
                  applyClientX(e.touches[0].clientX);
                }}
                onTouchMove={(e: ReactTouchEvent<HTMLDivElement>) => {
                  if (!draggingRef.current || e.touches.length === 0) return;
                  e.stopPropagation();
                  applyClientX(e.touches[0].clientX);
                }}
                onTouchEnd={() => {
                  draggingRef.current = false;
                }}
                onClick={(e: ReactMouseEvent<HTMLDivElement>) => {
                  e.stopPropagation();
                  applyClientX(e.clientX);
                }}
                style={{ padding: "10px 0", margin: "-10px 0", cursor: "pointer", touchAction: "none" }}
              >
                <div className="dm-slider-track" style={{ width: "100%" }}>
                  <div className="dm-slider-fill" style={{ width: `${volPct}%` }} />
                  <div className="dm-slider-thumb" style={{ left: `${volPct}%` }} />
                </div>
              </div>
            </Focusable>
            <span style={{ color: theme.textDim, fontSize: "0.72em", fontVariantNumeric: "tabular-nums", width: "2.5em", textAlign: "right", flexShrink: 0 }}>
              {volPct}%
            </span>
          </div>
        </div>
      </PanelSectionRow>
    </PanelSection>
  );
}

export function QAM() {
  const { pref: langPref, lang } = useLang();
  const [view, sv] = useState<View>(S.view);
  const [provider, sp] = useState<Provider>(S.provider);
  const [qr, sq] = useState<string | null>(S.qr);
  const [status, ss] = useState(S.status);
  const [account, sa] = useState<Account | null>(S.account);

  const setView = (v: View) => {
    S.view = v;
    sv(v);
    notifyQam();
  };
  const setProvider = (p: Provider) => {
    S.provider = p;
    sp(p);
    notifyQam();
  };
  const setQr = (q: string | null) => {
    S.qr = q;
    sq(q);
    notifyQam();
  };
  const setStatus = (s: string) => {
    S.status = s;
    ss(s);
    notifyQam();
  };
  const setAccount = (a: Account | null) => {
    S.account = a;
    sa(a);
    notifyQam();
  };
  const [cacheSize, ssz] = useState<number | null>(S.cacheSize);
  const setCacheSize = (n: number | null) => ((S.cacheSize = n), ssz(n));
  const [quality, sqa] = useState<Quality | null>(S.quality);
  const setQuality = (q: Quality | null) => ((S.quality = q), sqa(q));
  const [confirmData, setConfirmData] = useState(false);
  const uiStyle = useUiStyle();
  const gameLyrics = useGameLyricsConfig();

  const isZeroLogin = (p: Provider) => p === "local" || p === "audius" || p === "radio";

  const showAccount = async (activeProvider = S.provider) => {
    if (isZeroLogin(activeProvider)) {
      setAccount(null);
      setView("account");
      return;
    }
    try {
      setAccount(await api.getAccount());
    } catch (e) {
      console.error("[melodeck] get_account failed", e);
      setAccount(null);
    }
    setView("account");
  };

  useEffect(() => {
    return onLogin((msg) => {
      if (S.view !== "qr") return;
      setStatus(msg.type);
      if (msg.type === LoginStatus.Qr) setQr(`data:${msg.data.mimetype};base64,${msg.data.qr}`);
      else if (msg.type === LoginStatus.Done) {
        setQr(null);
        void showAccount(S.provider);
      } else if (TERMINAL.includes(msg.type)) {
        setQr(null);
        if (msg.type === LoginStatus.Error) reportError(errorText(msg.data.code), "qam");
        setView(provider === "qq" ? "qqmethod" : "pick");
      } else if (msg.type === LoginStatus.Scanned) {
        setQr(null);
      }
    });
  }, [provider]);

  useEffect(() => {
    return onProvider((e) => {
      reportError(errorText(e.data.code), "qam");
      if (S.view === "loading" || S.view === "qr") setView("pick");
    });
  }, []);

  useEffect(() => {
    const sync = () => {
      sv(S.view);
      sp(S.provider);
      sq(S.qr);
      ss(S.status);
      sa(S.account);
    };
    qamListeners.add(sync);
    sync();
    return () => {
      qamListeners.delete(sync);
    };
  }, []);

  useEffect(() => {
    if (S.primed || primingPromise) return;
    primingPromise = withTimeout(api.getProvider(), QAM_LOAD_TIMEOUT_MS)
      .then((st) => {
        S.primed = true;
        if (st.error) reportError(errorText(st.error), "qam");
        if (st.provider && st.loggedIn) {
          S.provider = st.provider as Provider;
          if (isZeroLogin(S.provider)) {
            S.account = null;
            S.view = "account";
            notifyQam();
            return Promise.resolve();
          }
          notifyQam();
          return withTimeout(api.getAccount(), QAM_LOAD_TIMEOUT_MS)
            .then((acc) => {
              S.account = acc;
              S.view = "account";
              notifyQam();
            })
            .catch(() => {
              S.account = null;
              S.view = "account";
              notifyQam();
            });
        }
        S.view = "pick";
        notifyQam();
        return Promise.resolve();
      })
      .catch((e) => {
        S.view = "pick";
        notifyQam();
        const msg = e instanceof Error ? e.message : String(e);
        reportError(msg === "timeout" ? errorText("timeout") : msg, "qam");
      })
      .finally(() => {
        primingPromise = null;
      });
  }, []);

  const pick = async (p: Exclude<Provider, null>) => {
    try {
      setProvider(p);
      setQr(null);
      setStatus("");
      setView("loading");
      await api.setProvider(p);
      setProviderSelected(true);
      announceProvider(p);
      if (isZeroLogin(p)) {
        await showAccount(p);
        return;
      }
      const st = await api.getProvider();
      if (st.loggedIn) return void showAccount(p);
      if (p === "qq") setView("qqmethod");
      else void startLogin(null);
    } catch (e) {
      setView("pick");
      reportError(e instanceof Error ? e.message : String(e), "qam");
    }
  };

  const startLogin = async (type: LoginType | null) => {
    setQr(null);
    setStatus("");
    setView("qr");
    await guard(() => api.login(type), "qam");
  };

  const doLogout = async () => {
    await guard(() => api.logout(), "qam");
    setAccount(null);
    setView("pick");
  };

  useEffect(() => {
    if (view === "pick" || view === "account") {
      api
        .getCacheSize()
        .then(setCacheSize)
        .catch(() => {});
      api
        .getQuality()
        .then(setQuality)
        .catch(() => {});
    }
  }, [view]);

  const doClearCache = async () => {
    try {
      setCacheSize(await api.clearCache());
      toaster.toast({ title: t("music"), body: t("cacheCleared") });
    } catch (e) {
      reportError(e instanceof Error ? e.message : String(e), "qam");
    }
  };

  const doClearData = async () => {
    if (!confirmData) {
      setConfirmData(true);
      setTimeout(() => setConfirmData(false), 4000);
      return;
    }
    setConfirmData(false);
    try {
      await api.clearData();
    } catch (e) {
      reportError(e instanceof Error ? e.message : String(e), "qam");
      return;
    }
    setAccount(null);
    setProvider(null);
    setProviderSelected(false);
    announceProvider(null);
    setView("pick");
  };

  const canGoBackToAccount = isZeroLogin(provider) || !!account;

  return (
    <div className="dm-qam" style={resolveUiVars(uiStyle, provider)}>
      <ThemeStyles />
      <QamMiniPlayer />

      <PanelSection title={t("music")}>
        <ErrorBanner scope="qam" />

        {view === "loading" && (
          <PanelSectionRow>
            <div style={{ opacity: 0.7, textAlign: "center", padding: "0.75rem 0" }}>
              {t("loading")}
            </div>
          </PanelSectionRow>
        )}

        {view === "pick" && (
          <>
            {(
              [
                {
                  id: "local" as const,
                  title: t("localMusic"),
                  desc: t("localDesc"),
                  icon: <FaFolderOpen />,
                  color: PROVIDER_PALETTES.local.accent,
                },
                {
                  id: "audius" as const,
                  title: t("audius"),
                  desc: t("audiusDesc"),
                  icon: <FaWaveSquare />,
                  color: PROVIDER_PALETTES.audius.accent,
                },
                {
                  id: "radio" as const,
                  title: t("radio"),
                  desc: t("radioDesc"),
                  icon: <FaBroadcastTower />,
                  color: PROVIDER_PALETTES.radio.accent,
                },
                {
                  id: "qq" as const,
                  title: t("qq"),
                  desc: t("qqDesc"),
                  icon: <FaMusic />,
                  color: PROVIDER_PALETTES.qq.accent,
                },
                {
                  id: "ncm" as const,
                  title: t("ncm"),
                  desc: t("ncmDesc"),
                  icon: <FaCompactDisc />,
                  color: PROVIDER_PALETTES.ncm.accent,
                },
              ] as const
            ).map((src) => (
              <PanelSectionRow key={src.id}>
                <Focusable
                  className="dm-interactive dm-qam-source"
                  onActivate={() => void pick(src.id)}
                >
                  <div
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 11,
                      background: `color-mix(in oklab, ${src.color} 20%, ${theme.surface3})`,
                      color: src.color,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    {src.icon}
                  </div>
                  <div style={{ minWidth: 0, flexGrow: 1 }}>
                    <div style={{ fontWeight: 700, fontSize: "0.9em", color: theme.text }}>
                      {src.title}
                    </div>
                    <div style={{ fontSize: "0.73em", color: theme.textDim, marginTop: "0.1rem" }}>
                      {src.desc}
                    </div>
                  </div>
                </Focusable>
              </PanelSectionRow>
            ))}

            {canGoBackToAccount && (
              <PanelSectionRow>
                <ButtonItem layout="below" onClick={() => setView("account")}>
                  {t("back")}
                </ButtonItem>
              </PanelSectionRow>
            )}
          </>
        )}

        {view === "qqmethod" && (
          <>
            <PanelSectionRow>
              <ButtonItem layout="below" onClick={() => void startLogin("qq")}>
                {t("qqLogin")}
              </ButtonItem>
            </PanelSectionRow>
            <PanelSectionRow>
              <ButtonItem layout="below" onClick={() => void startLogin("wx")}>
                {t("wxLogin")}
              </ButtonItem>
            </PanelSectionRow>
            <PanelSectionRow>
              <ButtonItem layout="below" onClick={() => setView("pick")}>
                {t("back")}
              </ButtonItem>
            </PanelSectionRow>
          </>
        )}

        {view === "qr" && (
          <>
            <PanelSectionRow>
              <div
                className="dm-qam-card"
                style={{ textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: "0.6rem" }}
              >
                {qr && (
                  <img
                    src={qr}
                    style={{
                      width: 192,
                      height: 192,
                      background: "#fff",
                      padding: 10,
                      borderRadius: 16,
                    }}
                    alt="QR"
                  />
                )}
                <div style={{ fontSize: "0.86em", color: theme.text }}>
                  {status ? loginStatusText(status) : t("loginQr")}
                </div>
              </div>
            </PanelSectionRow>
            <PanelSectionRow>
              <ButtonItem
                layout="below"
                onClick={() => setView(provider === "qq" ? "qqmethod" : "pick")}
              >
                {t("back")}
              </ButtonItem>
            </PanelSectionRow>
          </>
        )}

        {view === "account" && (
          <>
            <PanelSectionRow>
              <div className="dm-qam-card" style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                {isZeroLogin(provider) ? (
                  <>
                    <div
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 14,
                        background: "var(--md-accent-container)",
                        color: "var(--md-accent)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: "1.25em",
                        flexShrink: 0,
                      }}
                    >
                      {provider === "audius" ? (
                        <FaWaveSquare />
                      ) : provider === "radio" ? (
                        <FaBroadcastTower />
                      ) : (
                        <FaFolderOpen />
                      )}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, color: theme.text }}>
                        {provider === "audius"
                          ? t("audius")
                          : provider === "radio"
                            ? t("radio")
                            : t("localMusic")}
                      </div>
                      <div style={{ fontSize: "0.74em", color: theme.textDim, marginTop: "0.1rem" }}>
                        {provider === "audius"
                          ? t("audiusDesc")
                          : provider === "radio"
                            ? t("radioDesc")
                            : t("localDesc")}
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <CoverArt src={account?.avatar} size={46} radius="50%" kind="artist" />
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: "0.25rem",
                        alignItems: "flex-start",
                        minWidth: 0,
                      }}
                    >
                      <div style={{ fontWeight: 700, color: theme.text }}>
                        {account?.nickname || (provider === "qq" ? t("qq") : t("ncm"))}
                      </div>
                      {account?.vip && (
                        <span
                          style={{
                            fontSize: "0.72em",
                            fontWeight: 700,
                            padding: "0.1rem 0.55rem",
                            borderRadius: theme.radiusPill,
                            color: "#3a2c00",
                            background: "linear-gradient(90deg, #f6d365, #f0a020)",
                          }}
                        >
                          {vipText(account.vip)}
                        </span>
                      )}
                    </div>
                  </>
                )}
              </div>
            </PanelSectionRow>

            <PanelSectionRow>
              <ButtonItem
                layout="below"
                onClick={() => {
                  Navigation.Navigate(ROUTE);
                  Navigation.CloseSideMenus();
                }}
              >
                {t("openPlayer")}
              </ButtonItem>
            </PanelSectionRow>

            {!isZeroLogin(provider) && (
              <PanelSectionRow>
                <ButtonItem layout="below" onClick={doLogout}>
                  {t("logout")}
                </ButtonItem>
              </PanelSectionRow>
            )}

            <PanelSectionRow>
              <ButtonItem layout="below" onClick={() => setView("pick")}>
                {t("switchProvider")}
              </ButtonItem>
            </PanelSectionRow>
          </>
        )}

        <Footer />
      </PanelSection>

      {(view === "pick" || view === "account") && (
        <PanelSection title={t("appearanceAndLang")}>
          <PanelSectionRow>
            <DropdownItem
              label={t("language")}
              rgOptions={LANG_PREFS.map((lp) => ({ data: lp, label: langOptionLabel(lp) }))}
              selectedOption={langPref}
              onChange={(o) => setLangPref(o.data as LangPref)}
            />
          </PanelSectionRow>
          <PanelSectionRow>
            <DropdownItem
              label={t("uiStyle")}
              rgOptions={UI_STYLES.map((s) => ({ data: s, label: t(`style_${s}` as any) }))}
              selectedOption={uiStyle}
              onChange={(o) => setUiStyle(o.data as UiStyle)}
            />
          </PanelSectionRow>
          <PanelSectionRow>
            <div style={{ fontSize: "0.75em", color: "var(--md-on-surface-variant)" }}>
              {uiStyle === "oled" ? `${t("oledProtectHint")} · ${t("uiStyleDesc")}` : t("uiStyleDesc")}
            </div>
          </PanelSectionRow>
          <PanelSectionRow>
            <ToggleField
              label={t("gameLyricsToggle")}
              description={t("gameLyricsDesc")}
              checked={gameLyrics.enabled}
              onChange={(val) => setGameLyricsEnabled(val)}
            />
          </PanelSectionRow>
          {gameLyrics.enabled && (
            <PanelSectionRow>
              <DropdownItem
                label={t("gameLyricsPos")}
                rgOptions={[
                  { data: "top", label: overlayPosLabel("top", lang) },
                  { data: "bottom", label: overlayPosLabel("bottom", lang) },
                  { data: "top-left", label: overlayPosLabel("top-left", lang) },
                  { data: "top-right", label: overlayPosLabel("top-right", lang) },
                  { data: "bottom-left", label: overlayPosLabel("bottom-left", lang) },
                  { data: "bottom-right", label: overlayPosLabel("bottom-right", lang) },
                  ...(gameLyrics.position === "custom"
                    ? [{ data: "custom", label: overlayPosLabel("custom", lang) }]
                    : []),
                ]}
                selectedOption={gameLyrics.position}
                onChange={(o) => setGameLyricsPosition(o.data as OverlayPosition)}
              />
            </PanelSectionRow>
          )}
        </PanelSection>
      )}

      {(view === "pick" || view === "account") && !isZeroLogin(provider) && (
        <PanelSection title={t("quality")}>
          <PanelSectionRow>
            <DropdownItem
              label={t("qualityCap")}
              rgOptions={QUALITIES.map((q) => ({ data: q, label: t(`quality_${q}`) }))}
              selectedOption={quality ?? "high"}
              onChange={(o) =>
                guard(async () => setQuality(await api.setQuality(o.data as Quality)))
              }
            />
          </PanelSectionRow>
          <PanelSectionRow>
            <div style={{ fontSize: "0.75em", color: theme.textDim }}>{t("qualityDesc")}</div>
          </PanelSectionRow>
        </PanelSection>
      )}

      {(view === "pick" || view === "account") && (
        <PanelSection title={t("storage")}>
          <PanelSectionRow>
            <div style={{ fontSize: "0.8em", color: theme.textDim }}>
              {t("cacheUsage")}: {cacheSize == null ? "…" : fmtBytes(cacheSize)}
            </div>
          </PanelSectionRow>
          <PanelSectionRow>
            <ButtonItem layout="below" onClick={doClearCache}>
              {t("clearCache")}
            </ButtonItem>
          </PanelSectionRow>
          <PanelSectionRow>
            <ButtonItem layout="below" onClick={doClearData}>
              {confirmData ? t("clearDataConfirm") : t("clearData")}
            </ButtonItem>
          </PanelSectionRow>
          <PanelSectionRow>
            <div style={{ fontSize: "0.75em", color: theme.textDim }}>{t("clearDataDesc")}</div>
          </PanelSectionRow>
        </PanelSection>
      )}
    </div>
  );
}
