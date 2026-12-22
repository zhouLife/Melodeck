// Material You Dark Handheld Local & NAS Music Library:
// - Storage device pills (Internal Drive / TF Card / USB) placed directly in the top toolbar (no duplicate Browse button)
// - Built-in zero-sudo "Connect NAS" panel with WebDAV / SMB test connection, latency badge & interactive folder browser
// - Horizontal removable folder/NAS chips + instant filter + grouped Album & Artist browsing

import { FileSelectionType, openFilePicker } from "@decky/api";
import { DialogButton, Focusable, TextField } from "@decky/ui";
import { useEffect, useMemo, useState } from "react";
import {
  FaArrowLeft,
  FaCheckCircle,
  FaCompactDisc,
  FaFolder,
  FaFolderOpen,
  FaFolderPlus,
  FaHdd,
  FaMusic,
  FaPlay,
  FaPlug,
  FaQuestionCircle,
  FaSdCard,
  FaServer,
  FaSyncAlt,
  FaTimes,
  FaUser,
} from "react-icons/fa";

import {
  Album,
  Artist,
  NasDirEntry,
  NasProtocol,
  NasServer,
  Song,
  StorageDevice,
  api,
} from "../api";
import { t, useLang } from "../i18n";
import { LocalGuideCopy, getLocalGuide } from "../locales/localGuide";
import { playQueue } from "../player/usePlayer";
import { usePageAutoFocus } from "../ui/AppShell";
import { SONG_ROW_GAP, SONG_ROW_HEIGHT, SongRows, songListStyle } from "../ui/SongRow";
import { WindowedList } from "../ui/Windowed";
import { AlbumCard, ArtistCard, Grid } from "../ui/cards";
import { tapActivate } from "../ui/tapActivate";
import { theme } from "../ui/theme";

const ROOTS_KEY = "melodeck-local-roots";
const MAX_ROOTS = 32;

type BrowseMode = "tracks" | "albums" | "artists";

let cachedSongs: Song[] | null = null;
let cachedRootsKey = "";

function loadRoots(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(ROOTS_KEY) || "[]");
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

function isNasPath(path: string): boolean {
  return path.startsWith("nas://") || /(?:^|\/)(?:nas|smb|nfs|cifs|mnt)(?:\/|$)/i.test(path);
}

function folderLabel(path: string, nasServers: NasServer[]): string {
  if (path.startsWith("nas://")) {
    const rest = path.slice(6);
    const slash = rest.indexOf("/");
    const sid = slash === -1 ? rest : rest.slice(0, slash);
    const sub = slash === -1 ? "" : decodeURIComponent(rest.slice(slash + 1));
    const srv = nasServers.find((s) => s.id === sid);
    const host = srv?.label || srv?.host || "NAS";
    return sub ? `NAS · ${sub.split("/").slice(-1)[0]}` : `NAS · ${host}`;
  }
  const clean = path.replace(/[\\/]+$/, "");
  const parts = clean.split(/[\\/]/).filter(Boolean);
  if (parts.length >= 2) return `${parts[parts.length - 2]}/${parts[parts.length - 1]}`;
  return parts[0] || path;
}

function fmtStorageSize(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(0)} GB`;
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(0)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

function nasErrorText(code: string | undefined, guide: LocalGuideCopy): string {
  switch (code) {
    case "auth_failed":
      return guide.nasErrAuth;
    case "timeout":
      return guide.nasErrTimeout;
    case "not_found":
      return guide.nasErrNotFound;
    case "invalid_url":
      return guide.nasErrInvalidUrl;
    case "smb_unavailable":
      return guide.nasErrSmbUnavailable;
    default:
      return guide.nasErrConnect;
  }
}

export function LocalLibrary() {
  const { lang } = useLang();
  const guide = getLocalGuide(lang);
  const initialFocus = usePageAutoFocus();
  const [roots, setRoots] = useState(loadRoots);
  const [storages, setStorages] = useState<StorageDevice[]>([]);
  const [nasServers, setNasServers] = useState<NasServer[]>([]);
  const [songs, setSongs] = useState<Song[] | null>(() =>
    cachedRootsKey === JSON.stringify(loadRoots()) ? cachedSongs : null
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [notice, setNotice] = useState("");
  const [showGuide, setShowGuide] = useState(false);
  const [showNas, setShowNas] = useState(false);
  const [mode, setMode] = useState<BrowseMode>("tracks");
  const [filterText, setFilterText] = useState("");
  const [selectedGroup, setSelectedGroup] = useState<{ kind: "album" | "artist"; name: string } | null>(
    null
  );

  // In-app NAS panel state
  const [nasProtocol, setNasProtocol] = useState<NasProtocol>("webdav");
  const [nasAddress, setNasAddress] = useState("");
  const [nasUser, setNasUser] = useState("");
  const [nasPass, setNasPass] = useState("");
  const [nasBusy, setNasBusy] = useState(false);
  const [nasError, setNasError] = useState("");
  const [nasStatus, setNasStatus] = useState("");
  const [activeNas, setActiveNas] = useState<NasServer | null>(null);
  const [nasSubpath, setNasSubpath] = useState("");
  const [nasParent, setNasParent] = useState("");
  const [nasRootUri, setNasRootUri] = useState("");
  const [nasDirs, setNasDirs] = useState<NasDirEntry[]>([]);
  const [nasAudioCount, setNasAudioCount] = useState(0);

  useEffect(() => {
    let alive = true;
    api
      .getLocalStorages()
      .then((res) => {
        if (alive && Array.isArray(res?.devices)) setStorages(res.devices);
      })
      .catch(() => {});
    api
      .listNasServers()
      .then((res) => {
        if (alive && Array.isArray(res?.servers)) setNasServers(res.servers);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(ROOTS_KEY, JSON.stringify(roots));
    } catch {
      /* optional persistence */
    }
  }, [roots]);

  async function scan(targetRoots = roots) {
    if (targetRoots.length === 0) {
      cachedSongs = [];
      cachedRootsKey = "[]";
      setSongs([]);
      return;
    }
    setBusy(true);
    setError(false);
    setNotice("");
    try {
      const result = await api.scanLocalLibrary(targetRoots);
      cachedSongs = result.tracks;
      cachedRootsKey = JSON.stringify(targetRoots);
      setSongs(result.tracks);
    } catch {
      setSongs([]);
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const key = JSON.stringify(roots);
    if (roots.length > 0 && (songs === null || cachedRootsKey !== key)) {
      void scan(roots);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function addRootUri(uri: string) {
    if (!uri) return;
    if (roots.length >= MAX_ROOTS) {
      setNotice(t("localFolderLimit"));
      return;
    }
    if (roots.includes(uri)) {
      setNotice(t("localFolderExists"));
      return;
    }
    const next = [...roots, uri];
    setRoots(next);
    setSelectedGroup(null);
    setNotice(`${t("localFolderEnabled")}: ${folderLabel(uri, nasServers)}`);
    void scan(next);
  }

  async function addRoot() {
    if (roots.length >= MAX_ROOTS) {
      setNotice(t("localFolderLimit"));
      return;
    }
    try {
      const selected = await openFilePicker(
        FileSelectionType.FOLDER,
        roots.filter((r) => !r.startsWith("nas://")).slice(-1)[0] || "/home/deck",
        false,
        true
      );
      const path = selected.realpath || selected.path;
      if (path) addRootUri(path);
    } catch {
      // Closing the native Decky picker is a normal cancel action.
    }
  }

  async function browseStorageDevice(dev: StorageDevice) {
    if (roots.length >= MAX_ROOTS) {
      setNotice(t("localFolderLimit"));
      return;
    }
    try {
      const selected = await openFilePicker(FileSelectionType.FOLDER, dev.path, false, true);
      const path = selected.realpath || selected.path;
      if (path) addRootUri(path);
    } catch {
      // Closing the native Decky picker is a normal cancel action.
    }
  }

  const removeRoot = (target: string) => {
    const next = roots.filter((item) => item !== target);
    setRoots(next);
    setSelectedGroup(null);
    if (next.length === 0) {
      cachedSongs = [];
      cachedRootsKey = "[]";
      setSongs([]);
    } else {
      void scan(next);
    }
  };

  async function handleTestNas() {
    const addr = nasAddress.trim();
    if (!addr) {
      setNasError(guide.nasErrInvalidUrl);
      return;
    }
    setNasBusy(true);
    setNasError("");
    setNasStatus("");
    try {
      const res = await api.testNasConnection({
        protocol: nasProtocol,
        url: addr,
        username: nasUser.trim(),
        password: nasPass,
      });
      if (!res.ok || !res.server) {
        setNasError(nasErrorText(res.error, guide));
        setActiveNas(null);
        setNasDirs([]);
        return;
      }
      setActiveNas(res.server);
      setNasSubpath(res.subpath || "");
      setNasParent(res.parent || "");
      setNasRootUri(res.root_uri || "");
      setNasDirs(res.dirs || []);
      setNasAudioCount(res.audio_count || 0);
      setNasStatus(guide.nasConnected(res.latency_ms || 1));
      setNasServers((prev) => {
        const rest = prev.filter((s) => s.id !== res.server!.id);
        return [...rest, res.server!];
      });
    } catch {
      setNasError(guide.nasErrConnect);
    } finally {
      setNasBusy(false);
    }
  }

  async function handleBrowseNas(server: NasServer, subpath: string) {
    setNasBusy(true);
    setNasError("");
    try {
      const res = await api.browseNasDir(server.id, subpath);
      if (!res.ok) {
        setNasError(nasErrorText(res.error, guide));
        return;
      }
      setActiveNas(res.server || server);
      setNasSubpath(res.subpath || "");
      setNasParent(res.parent || "");
      setNasRootUri(res.root_uri || "");
      setNasDirs(res.dirs || []);
      setNasAudioCount(res.audio_count || 0);
      if (!nasStatus) setNasStatus(server.label || server.host);
    } catch {
      setNasError(guide.nasErrConnect);
    } finally {
      setNasBusy(false);
    }
  }

  async function handleRemoveNasServer(serverId: string) {
    try {
      const res = await api.removeNasServer(serverId);
      setNasServers(res.servers || []);
      if (activeNas?.id === serverId) {
        setActiveNas(null);
        setNasDirs([]);
        setNasRootUri("");
        setNasStatus("");
      }
      const nextRoots = roots.filter((r) => !r.startsWith(`nas://${serverId}`));
      if (nextRoots.length !== roots.length) {
        setRoots(nextRoots);
        void scan(nextRoots);
      }
    } catch {
      /* ignore */
    }
  }

  const normalizedQuery = filterText.trim().toLowerCase();

  const filteredSongs = useMemo(() => {
    if (!songs) return [];
    let list = songs;
    if (selectedGroup) {
      list = list.filter((s) =>
        selectedGroup.kind === "album"
          ? (s.album || t("localUnknownAlbum")) === selectedGroup.name
          : (s.singer || t("localUnknownArtist")) === selectedGroup.name
      );
    }
    if (normalizedQuery) {
      list = list.filter(
        (s) =>
          s.name.toLowerCase().includes(normalizedQuery) ||
          s.singer.toLowerCase().includes(normalizedQuery) ||
          s.album.toLowerCase().includes(normalizedQuery)
      );
    }
    return list;
  }, [songs, selectedGroup, normalizedQuery]);

  const albums = useMemo<Album[]>(() => {
    if (!songs) return [];
    const map = new Map<string, Album>();
    for (const s of songs) {
      const name = s.album || t("localUnknownAlbum");
      const existing = map.get(name);
      if (existing) {
        existing.count += 1;
        if (!existing.cover && s.cover) existing.cover = s.cover;
      } else {
        map.set(name, {
          id: name,
          name,
          cover: s.cover,
          artist: s.singer || t("localUnknownArtist"),
          count: 1,
        });
      }
    }
    return Array.from(map.values());
  }, [songs, lang]);

  const artists = useMemo<Artist[]>(() => {
    if (!songs) return [];
    const map = new Map<string, Artist>();
    for (const s of songs) {
      const name = s.singer || t("localUnknownArtist");
      if (!map.has(name)) {
        map.set(name, { id: name, name, avatar: s.cover });
      }
    }
    return Array.from(map.values());
  }, [songs, lang]);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "0.55rem",
        minWidth: 0,
        minHeight: 0,
        flexGrow: 1,
      }}
    >
      {/* Consolidated Top Bar: Storage Device Pills directly here + NAS + Scan + Play All + Guide + View Switcher */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "0.45rem",
          padding: "0.48rem 0.62rem",
          borderRadius: theme.radius,
          background: theme.surface1,
          border: `1px solid ${theme.outline}`,
          flexShrink: 0,
        }}
      >
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "0.45rem",
          }}
        >
          {/* Storage pills replace redundant "Browse and add folder" button */}
          <Focusable
            flow-children="row"
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.45rem",
              flexWrap: "wrap",
              flexShrink: 0,
            }}
          >
            {storages.length > 0 ? (
              storages.map((dev, idx) => {
                const normDev = dev.path.replace(/[\\/]+$/, "");
                const folderCount = roots.filter(
                  (r) => !r.startsWith("nas://") && (r === normDev || r.startsWith(normDev + "/"))
                ).length;
                const hasFolders = folderCount > 0;
                const isSd = dev.kind === "sdcard";
                const title =
                  dev.kind === "internal"
                    ? guide.internalDriveLabel
                    : dev.label || guide.tfCardLabel;
                const capText =
                  dev.total_bytes > 0
                    ? `${fmtStorageSize(dev.free_bytes)} / ${fmtStorageSize(dev.total_bytes)}`
                    : "";
                return (
                  <Focusable
                    key={dev.id}
                    className="dm-interactive"
                    {...tapActivate(() => void browseStorageDevice(dev))}
                    {...(initialFocus && idx === 0 ? ({ autoFocus: true } as object) : {})}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "0.48rem",
                      padding: "0.34rem 0.72rem",
                      borderRadius: theme.radiusPill,
                      background: theme.surface2,
                      color: theme.text,
                      border: hasFolders
                        ? "1px solid color-mix(in oklab, var(--md-accent) 55%, var(--md-outline))"
                        : `1px solid ${theme.outline}`,
                      cursor: "pointer",
                      flexShrink: 0,
                    }}
                  >
                    {isSd ? (
                      <FaSdCard style={{ fontSize: "1.08em", color: "var(--md-accent)", flexShrink: 0 }} />
                    ) : dev.kind === "internal" ? (
                      <FaHdd
                        style={{
                          fontSize: "1.02em",
                          color: hasFolders ? "var(--md-accent)" : theme.textDim,
                          flexShrink: 0,
                        }}
                      />
                    ) : (
                      <FaServer style={{ fontSize: "1em", color: "var(--md-accent)", flexShrink: 0 }} />
                    )}
                    <div style={{ display: "flex", flexDirection: "column", minWidth: 0, lineHeight: 1.18 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.32rem", fontSize: "0.8em", fontWeight: 700, whiteSpace: "nowrap" }}>
                        <span>{title}</span>
                        {hasFolders && (
                          <span
                            style={{
                              fontSize: "0.72em",
                              fontWeight: 700,
                              padding: "0 0.36rem",
                              borderRadius: theme.radiusPill,
                              background: "var(--md-accent-container)",
                              color: "var(--md-accent)",
                              fontVariantNumeric: "tabular-nums",
                            }}
                          >
                            {folderCount}
                          </span>
                        )}
                      </div>
                      {capText && (
                        <span
                          style={{
                            fontSize: "0.66em",
                            color: theme.textDim,
                            fontVariantNumeric: "tabular-nums",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {capText}
                        </span>
                      )}
                    </div>
                  </Focusable>
                );
              })
            ) : (
              <DialogButton
                className="dm-interactive dm-btn-tonal"
                onClick={() => void addRoot()}
                disabled={roots.length >= MAX_ROOTS}
                {...(initialFocus ? ({ autoFocus: true } as object) : {})}
                style={{
                  minWidth: 0,
                  width: "auto",
                  padding: "0.38rem 0.8rem",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.4rem",
                  fontSize: "0.82em",
                }}
              >
                <FaFolderPlus style={{ color: "var(--md-accent)" }} />
                <span>{t("addFolder")}</span>
              </DialogButton>
            )}

            <DialogButton
              className={`dm-interactive ${showNas ? "dm-btn-primary" : "dm-btn-tonal"}`}
              onClick={() => {
                setShowNas((v) => !v);
                setShowGuide(false);
              }}
              style={{
                minWidth: 0,
                width: "auto",
                padding: "0.38rem 0.78rem",
                display: "inline-flex",
                alignItems: "center",
                gap: "0.38rem",
                fontSize: "0.82em",
              }}
            >
              <FaPlug style={{ color: showNas ? undefined : "var(--md-accent)" }} />
              <span>{showNas ? guide.nasHideBtn : guide.nasBtn}</span>
            </DialogButton>

            <DialogButton
              className="dm-interactive dm-btn-primary"
              onClick={() => void scan()}
              disabled={busy || roots.length === 0}
              style={{
                minWidth: 0,
                width: "auto",
                padding: "0.38rem 0.8rem",
                display: "inline-flex",
                alignItems: "center",
                gap: "0.38rem",
                fontSize: "0.82em",
              }}
            >
              <FaSyncAlt />
              <span>{busy ? t("loading") : t("scanMusic")}</span>
            </DialogButton>

            {filteredSongs.length > 0 && (
              <DialogButton
                className="dm-interactive dm-btn-tonal"
                onClick={() => playQueue(filteredSongs, 0)}
                style={{
                  minWidth: 0,
                  width: "auto",
                  padding: "0.38rem 0.76rem",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.36rem",
                  fontSize: "0.82em",
                }}
              >
                <FaPlay style={{ fontSize: "0.82em", color: "var(--md-accent)" }} />
                <span>{t("playAll")}</span>
              </DialogButton>
            )}

            <DialogButton
              className="dm-interactive dm-btn-tonal"
              onClick={() => {
                setShowGuide((v) => !v);
                setShowNas(false);
              }}
              aria-label={guide.buttonLabel}
              style={{
                minWidth: 0,
                width: "auto",
                padding: "0.38rem 0.62rem",
                display: "inline-flex",
                alignItems: "center",
                gap: "0.3rem",
                fontSize: "0.8em",
              }}
            >
              <FaQuestionCircle style={{ color: "var(--md-accent)" }} />
              <span>{showGuide ? guide.hideLabel : guide.buttonLabel}</span>
            </DialogButton>
          </Focusable>

          {/* View switcher pills (All / Albums / Artists) */}
          <Focusable style={{ display: "flex", alignItems: "center", gap: "0.3rem", marginLeft: "auto" }}>
            {(
              [
                { id: "tracks", label: t("localAllTracks"), icon: <FaMusic /> },
                { id: "albums", label: t("localAlbums"), icon: <FaCompactDisc /> },
                { id: "artists", label: t("localArtists"), icon: <FaUser /> },
              ] as const
            ).map((item) => (
              <Focusable
                key={item.id}
                className="dm-interactive dm-chip"
                data-active={mode === item.id && !selectedGroup ? "true" : "false"}
                {...tapActivate(() => {
                  setSelectedGroup(null);
                  setMode(item.id);
                })}
                style={{
                  padding: "0.26rem 0.64rem",
                  fontSize: "0.78em",
                  fontWeight: 600,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.32rem",
                  whiteSpace: "nowrap",
                }}
              >
                {item.icon}
                <span>{item.label}</span>
              </Focusable>
            ))}
          </Focusable>
        </div>

        {/* Removable selected folder / NAS chips inside compact bottom strip of toolbar */}
        {(roots.length > 0 || (songs && songs.length > 0)) && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.42rem",
              flexWrap: "wrap",
            }}
          >
            {roots.map((root) => (
              <Focusable
                key={root}
                className="dm-interactive dm-chip"
                {...tapActivate(() => removeRoot(root))}
                onSecondaryButton={() => removeRoot(root)}
                onSecondaryActionDescription={t("removeFolder")}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.35rem",
                  padding: "0.18rem 0.58rem",
                  fontSize: "0.76em",
                  maxWidth: 260,
                }}
              >
                {isNasPath(root) ? (
                  <FaServer style={{ color: "var(--md-accent)", flexShrink: 0 }} />
                ) : (
                  <FaFolderOpen style={{ color: "var(--md-accent)", flexShrink: 0 }} />
                )}
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {folderLabel(root, nasServers)}
                </span>
                <FaTimes style={{ fontSize: "0.72em", opacity: 0.65, flexShrink: 0 }} />
              </Focusable>
            ))}
            {songs && songs.length > 0 && (
              <span
                style={{
                  color: theme.textDim,
                  fontSize: "0.76em",
                  fontVariantNumeric: "tabular-nums",
                  marginLeft: "auto",
                }}
              >
                {filteredSongs.length} {t("localTrackCount")}
              </span>
            )}
          </div>
        )}
      </div>

      {/* In-App Direct NAS Connection, Connection Test & Folder Browser */}
      {showNas && (
        <div
          style={{
            padding: "0.78rem 0.92rem",
            borderRadius: theme.radius,
            background: theme.surface1,
            border: "1px solid color-mix(in oklab, var(--md-accent) 42%, var(--md-outline))",
            display: "flex",
            flexDirection: "column",
            gap: "0.55rem",
            flexShrink: 0,
            maxHeight: "58%",
            overflowY: "auto",
          }}
        >
          {/* Saved NAS chips */}
          {nasServers.length > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: "0.42rem", flexWrap: "wrap" }}>
              <span style={{ fontSize: "0.76em", color: theme.textDim, fontWeight: 600 }}>
                {guide.nasSavedTitle}:
              </span>
              {nasServers.map((srv) => (
                <div key={srv.id} style={{ display: "inline-flex", alignItems: "center", gap: "0.18rem" }}>
                  <Focusable
                    className="dm-interactive dm-chip"
                    data-active={activeNas?.id === srv.id ? "true" : "false"}
                    {...tapActivate(() => {
                      setNasProtocol(srv.protocol);
                      setNasAddress(srv.url);
                      setNasUser(srv.username || "");
                      setNasPass("");
                      void handleBrowseNas(srv, "");
                    })}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "0.35rem",
                      padding: "0.22rem 0.6rem",
                      fontSize: "0.76em",
                    }}
                  >
                    <FaServer style={{ color: "var(--md-accent)" }} />
                    <span>{srv.label || srv.host}</span>
                  </Focusable>
                  <Focusable
                    className="dm-interactive dm-chip"
                    aria-label={guide.nasRemoveServer}
                    {...tapActivate(() => void handleRemoveNasServer(srv.id))}
                    style={{ padding: "0.22rem 0.42rem", fontSize: "0.72em", opacity: 0.78 }}
                  >
                    <FaTimes />
                  </Focusable>
                </div>
              ))}
            </div>
          )}

          {/* Protocol selector */}
          <Focusable flow-children="row" style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
            {(
              [
                { id: "webdav", label: guide.nasProtocolWebdav },
                { id: "smb", label: guide.nasProtocolSmb },
              ] as const
            ).map((p) => (
              <Focusable
                key={p.id}
                className="dm-interactive dm-chip"
                data-active={nasProtocol === p.id ? "true" : "false"}
                {...tapActivate(() => {
                  setNasProtocol(p.id);
                  setNasError("");
                })}
                style={{ padding: "0.24rem 0.72rem", fontSize: "0.78em", fontWeight: 600 }}
              >
                {p.label}
              </Focusable>
            ))}
            <span style={{ fontSize: "0.72em", color: theme.textDim, marginLeft: "0.25rem" }}>
              {guide.nasTipWebdav}
            </span>
          </Focusable>

          {/* Address + Credentials inputs */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "minmax(220px, 2fr) minmax(110px, 1fr) minmax(110px, 1fr) auto",
              gap: "0.5rem",
              alignItems: "end",
            }}
          >
            <Focusable>
              <TextField
                label={guide.nasAddrLabel}
                value={nasAddress}
                onChange={(e) => setNasAddress(e.target.value)}
                {...({
                  placeholder:
                    nasProtocol === "webdav"
                      ? guide.nasAddrPlaceholderWebdav
                      : guide.nasAddrPlaceholderSmb,
                } as object)}
              />
            </Focusable>
            <Focusable>
              <TextField
                label={guide.nasUserLabel}
                value={nasUser}
                onChange={(e) => setNasUser(e.target.value)}
              />
            </Focusable>
            <Focusable>
              <TextField
                label={guide.nasPassLabel}
                bIsPassword
                value={nasPass}
                onChange={(e) => setNasPass(e.target.value)}
              />
            </Focusable>
            <DialogButton
              className="dm-interactive dm-btn-primary"
              disabled={nasBusy}
              onClick={() => void handleTestNas()}
              style={{
                minWidth: 0,
                width: "auto",
                height: 40,
                padding: "0 0.9rem",
                display: "inline-flex",
                alignItems: "center",
                gap: "0.4rem",
                fontSize: "0.82em",
                whiteSpace: "nowrap",
              }}
            >
              <FaPlug />
              <span>{nasBusy ? guide.nasTesting : guide.nasTestBtn}</span>
            </DialogButton>
          </div>

          {nasError && (
            <div style={{ color: "#ff897d", fontSize: "0.8em", fontWeight: 600 }}>{nasError}</div>
          )}

          {nasStatus && !nasError && (
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.38rem",
                color: "#7dd898",
                fontSize: "0.8em",
                fontWeight: 600,
              }}
            >
              <FaCheckCircle />
              <span>{nasStatus}</span>
            </div>
          )}

          {/* Interactive NAS Folder Browser */}
          {activeNas && (
            <div
              style={{
                padding: "0.6rem 0.72rem",
                borderRadius: 12,
                background: theme.surface2,
                border: `1px solid ${theme.outline}`,
                display: "flex",
                flexDirection: "column",
                gap: "0.48rem",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                <span style={{ fontSize: "0.8em", color: theme.text, fontWeight: 700, fontFamily: "monospace" }}>
                  /{nasSubpath}
                </span>
                {nasSubpath && (
                  <DialogButton
                    className="dm-interactive dm-btn-tonal"
                    disabled={nasBusy}
                    onClick={() => void handleBrowseNas(activeNas, nasParent)}
                    style={{
                      minWidth: 0,
                      width: "auto",
                      padding: "0.24rem 0.65rem",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "0.32rem",
                      fontSize: "0.76em",
                    }}
                  >
                    <FaArrowLeft />
                    <span>{guide.nasUpLevel}</span>
                  </DialogButton>
                )}
                <DialogButton
                  className="dm-interactive dm-btn-primary"
                  disabled={!nasRootUri}
                  onClick={() => {
                    addRootUri(nasRootUri);
                    setShowNas(false);
                  }}
                  style={{
                    minWidth: 0,
                    width: "auto",
                    marginLeft: "auto",
                    padding: "0.28rem 0.8rem",
                    fontSize: "0.78em",
                    fontWeight: 700,
                  }}
                >
                  {guide.nasAddThisFolder(nasAudioCount)}
                </DialogButton>
              </div>

              {nasDirs.length === 0 ? (
                <div style={{ fontSize: "0.76em", color: theme.textDim }}>{guide.nasNoSubdirs}</div>
              ) : (
                <Focusable
                  flow-children="row"
                  style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}
                >
                  {nasDirs.map((dir) => (
                    <Focusable
                      key={dir.subpath}
                      className="dm-interactive dm-chip"
                      {...tapActivate(() => void handleBrowseNas(activeNas, dir.subpath))}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "0.38rem",
                        padding: "0.28rem 0.68rem",
                        fontSize: "0.8em",
                        background: theme.surface3,
                      }}
                    >
                      <FaFolder style={{ color: "var(--md-accent)" }} />
                      <span>{dir.name}</span>
                    </Focusable>
                  ))}
                </Focusable>
              )}
            </div>
          )}
        </div>
      )}

      {showGuide && (
        <div
          style={{
            padding: "0.78rem 0.92rem",
            borderRadius: theme.radius,
            background: theme.surface1,
            border: `1px solid ${theme.outline}`,
            display: "flex",
            flexDirection: "column",
            gap: "0.42rem",
            flexShrink: 0,
            maxHeight: "40%",
            overflowY: "auto",
            fontSize: "0.8em",
            lineHeight: 1.48,
          }}
        >
          <div style={{ color: theme.text, fontWeight: 700 }}>{guide.formatsTitle}</div>
          <div style={{ color: "var(--md-accent)", fontWeight: 600 }}>{guide.formatsBody}</div>
          <div style={{ color: theme.textDim }}>{guide.lyricsCoverHint}</div>
          <div style={{ color: "#ffbf75" }}>{guide.encryptedHint}</div>
          <div style={{ color: theme.text, fontWeight: 700, marginTop: "0.28rem" }}>
            {guide.nasTitle}
          </div>
          {guide.nasSteps.map((step, idx) => (
            <div
              key={idx}
              style={{
                color: theme.textDim,
                whiteSpace: "pre-wrap",
                fontFamily: step.includes("sudo mount") ? "monospace" : undefined,
                fontSize: step.includes("sudo mount") ? "0.9em" : undefined,
                background: step.includes("sudo mount") ? theme.surface2 : undefined,
                padding: step.includes("sudo mount") ? "0.36rem 0.52rem" : undefined,
                borderRadius: step.includes("sudo mount") ? 8 : undefined,
                wordBreak: "break-all",
              }}
            >
              {step}
            </div>
          ))}
        </div>
      )}

      {notice && (
        <div style={{ color: "var(--md-accent)", fontSize: "0.82em", flexShrink: 0 }}>{notice}</div>
      )}
      {error && (
        <div style={{ color: "#ff897d", fontSize: "0.84em", flexShrink: 0 }}>
          {t("localScanError")}
        </div>
      )}

      {/* Selected album/artist breadcrumb or instant filter bar */}
      {selectedGroup ? (
        <div style={{ display: "flex", alignItems: "center", gap: "0.65rem", flexShrink: 0 }}>
          <DialogButton
            className="dm-interactive dm-btn-tonal"
            onClick={() => setSelectedGroup(null)}
            style={{
              minWidth: 0,
              width: "auto",
              padding: "0.35rem 0.8rem",
              display: "inline-flex",
              alignItems: "center",
              gap: "0.4rem",
              fontSize: "0.84em",
            }}
          >
            <FaArrowLeft />
            <span>{t("backToAll")}</span>
          </DialogButton>
          <span style={{ color: theme.text, fontWeight: 700, fontSize: "0.95em" }}>
            {selectedGroup.name}
          </span>
        </div>
      ) : (
        songs &&
        songs.length > 0 &&
        mode === "tracks" && (
          <Focusable style={{ flexShrink: 0 }}>
            <TextField
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              {...({ placeholder: t("localFilterPlaceholder") } as object)}
            />
          </Focusable>
        )
      )}

      {/* Main Content Area (do not wrap WindowedList in a second overflowY:auto container) */}
      <div
        className={mode === "tracks" || selectedGroup ? undefined : "dm-scroll"}
        style={{
          ...songListStyle,
          overflowY:
            roots.length > 0 &&
            songs !== null &&
            songs.length > 0 &&
            filteredSongs.length > 0 &&
            (mode === "tracks" || !!selectedGroup)
              ? "hidden"
              : "auto",
        }}
      >
        {roots.length === 0 || songs === null ? (
          <div
            style={{
              margin: "auto",
              maxWidth: 560,
              textAlign: "center",
              padding: "1.35rem 1.5rem",
              borderRadius: theme.radiusLg,
              background: theme.surface1,
              border: `1px solid ${theme.outline}`,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: "0.55rem",
            }}
          >
            <div
              style={{
                width: 52,
                height: 52,
                borderRadius: 16,
                background: "var(--md-accent-container)",
                color: "var(--md-accent)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "1.4em",
              }}
            >
              <FaFolderOpen />
            </div>
            <div style={{ color: theme.text, fontWeight: 700, fontSize: "1.02em" }}>
              {t("localLibraryTitle")}
            </div>
            <div style={{ color: theme.textDim, fontSize: "0.84em", lineHeight: 1.48 }}>
              {t("localPathHint")}
            </div>
            <div
              style={{
                color: "var(--md-accent)",
                fontSize: "0.78em",
                fontWeight: 600,
                lineHeight: 1.45,
              }}
            >
              {guide.formatsBody}
            </div>
            <div style={{ color: theme.textMuted, fontSize: "0.76em", lineHeight: 1.42 }}>
              {guide.encryptedHint}
            </div>
          </div>
        ) : songs.length === 0 ? (
          <div style={{ margin: "auto", color: theme.textDim }}>
            {busy ? t("loading") : t("localEmpty")}
          </div>
        ) : mode === "albums" && !selectedGroup ? (
          <Grid cols={5}>
            {albums.map((album) => (
              <AlbumCard
                key={album.id}
                album={album}
                onActivate={() => setSelectedGroup({ kind: "album", name: album.name })}
              />
            ))}
          </Grid>
        ) : mode === "artists" && !selectedGroup ? (
          <Grid cols={5}>
            {artists.map((artist) => (
              <ArtistCard
                key={artist.id}
                artist={artist}
                onActivate={() => setSelectedGroup({ kind: "artist", name: artist.name })}
              />
            ))}
          </Grid>
        ) : filteredSongs.length === 0 ? (
          <div style={{ margin: "auto", color: theme.textDim }}>{t("localNoMatch")}</div>
        ) : (
          <WindowedList
            items={filteredSongs}
            itemHeight={SONG_ROW_HEIGHT}
            gap={SONG_ROW_GAP}
            renderItem={(song, index) => (
              <SongRows songs={[song]} queue={filteredSongs} startIndex={index} />
            )}
            style={songListStyle}
          />
        )}
      </div>
    </div>
  );
}
