// Material You Dark Handheld Local Music Library:
// - Compact single-bar top controls (Add Folder + Scan + All/Albums/Artists view switcher)
// - Horizontal removable folder chips (zero vertical bloat on 7" Steam Deck screen)
// - Instant track filter + grouped Album & Artist browsing powered by pure-Python metadata/cover scanner
// - Module-level track cache so tab switching stays instant

import { FileSelectionType, openFilePicker } from "@decky/api";
import { DialogButton, Focusable, TextField } from "@decky/ui";
import { useEffect, useMemo, useState } from "react";
import {
  FaArrowLeft,
  FaCheckCircle,
  FaCompactDisc,
  FaFolderOpen,
  FaFolderPlus,
  FaHdd,
  FaMusic,
  FaPlay,
  FaQuestionCircle,
  FaSdCard,
  FaServer,
  FaSyncAlt,
  FaTimes,
  FaUser,
} from "react-icons/fa";

import { Album, Artist, Song, StorageDevice, api } from "../api";
import { t, useLang } from "../i18n";
import { getLocalGuide } from "../locales/localGuide";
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

function folderLabel(path: string): string {
  const clean = path.replace(/[\\/]+$/, "");
  const parts = clean.split(/[\\/]/).filter(Boolean);
  if (parts.length >= 2) return `${parts[parts.length - 2]}/${parts[parts.length - 1]}`;
  return parts[0] || path;
}

function fmtStorageSize(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

function isNasPath(path: string): boolean {
  return /(?:^|\/)(?:nas|smb|nfs|cifs|mnt)(?:\/|$)/i.test(path);
}

export function LocalLibrary() {
  const { lang } = useLang();
  const guide = getLocalGuide(lang);
  const initialFocus = usePageAutoFocus();
  const [roots, setRoots] = useState(loadRoots);
  const [storages, setStorages] = useState<StorageDevice[]>([]);
  const [songs, setSongs] = useState<Song[] | null>(() =>
    cachedRootsKey === JSON.stringify(loadRoots()) ? cachedSongs : null
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [notice, setNotice] = useState("");
  const [showGuide, setShowGuide] = useState(false);
  const [mode, setMode] = useState<BrowseMode>("tracks");
  const [filterText, setFilterText] = useState("");
  const [selectedGroup, setSelectedGroup] = useState<{ kind: "album" | "artist"; name: string } | null>(
    null
  );

  useEffect(() => {
    let alive = true;
    api
      .getLocalStorages()
      .then((res) => {
        if (alive && Array.isArray(res?.devices)) setStorages(res.devices);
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

  // Auto-scan once on mount when user already has saved folders
  useEffect(() => {
    const key = JSON.stringify(roots);
    if (roots.length > 0 && (songs === null || cachedRootsKey !== key)) {
      void scan(roots);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function addRoot(initialDir?: string) {
    if (roots.length >= MAX_ROOTS) {
      setNotice(t("localFolderLimit"));
      return;
    }
    try {
      const selected = await openFilePicker(
        FileSelectionType.FOLDER,
        initialDir || roots[roots.length - 1] || "/home/deck",
        false,
        true
      );
      const path = selected.realpath || selected.path;
      if (!path) return;
      if (roots.includes(path)) {
        setNotice(t("localFolderExists"));
        return;
      }
      const next = [...roots, path];
      setRoots(next);
      setNotice(`${t("localFolderEnabled")}: ${folderLabel(path)}`);
      void scan(next);
    } catch {
      // Closing the native Decky picker is a normal cancel action.
    }
  }

  const toggleStorageRoot = (dev: StorageDevice) => {
    if (roots.includes(dev.path)) {
      const next = roots.filter((item) => item !== dev.path);
      setRoots(next);
      setSelectedGroup(null);
      if (next.length === 0) {
        cachedSongs = [];
        cachedRootsKey = "[]";
        setSongs([]);
      } else {
        void scan(next);
      }
      return;
    }
    if (roots.length >= MAX_ROOTS) {
      setNotice(t("localFolderLimit"));
      return;
    }
    const next = [...roots, dev.path];
    setRoots(next);
    setSelectedGroup(null);
    setNotice(`${t("localFolderEnabled")}: ${dev.label || guide.internalDriveLabel}`);
    void scan(next);
  };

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
        gap: "0.65rem",
        minWidth: 0,
        minHeight: 0,
        flexGrow: 1,
      }}
    >
      {/* Top Action Toolbar: compact M3 surface bar */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: "0.55rem",
          padding: "0.5rem 0.65rem",
          borderRadius: theme.radius,
          background: theme.surface1,
          border: `1px solid ${theme.outline}`,
          flexShrink: 0,
        }}
      >
        <Focusable style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexShrink: 0 }}>
          <DialogButton
            className="dm-interactive dm-btn-tonal"
            onClick={() => void addRoot()}
            disabled={roots.length >= MAX_ROOTS}
            {...(initialFocus ? ({ autoFocus: true } as object) : {})}
            style={{
              minWidth: 0,
              width: "auto",
              padding: "0.42rem 0.85rem",
              display: "inline-flex",
              alignItems: "center",
              gap: "0.45rem",
              fontSize: "0.86em",
            }}
          >
            <FaFolderPlus style={{ color: "var(--md-accent)" }} />
            <span>{t("addFolder")}</span>
          </DialogButton>

          <DialogButton
            className="dm-interactive dm-btn-primary"
            onClick={() => void scan()}
            disabled={busy || roots.length === 0}
            style={{
              minWidth: 0,
              width: "auto",
              padding: "0.42rem 0.9rem",
              display: "inline-flex",
              alignItems: "center",
              gap: "0.45rem",
              fontSize: "0.86em",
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
                padding: "0.42rem 0.85rem",
                display: "inline-flex",
                alignItems: "center",
                gap: "0.4rem",
                fontSize: "0.86em",
              }}
            >
              <FaPlay style={{ fontSize: "0.85em", color: "var(--md-accent)" }} />
              <span>{t("playAll")}</span>
            </DialogButton>
          )}

          <DialogButton
            className="dm-interactive dm-btn-tonal"
            onClick={() => setShowGuide((v) => !v)}
            style={{
              minWidth: 0,
              width: "auto",
              padding: "0.42rem 0.78rem",
              display: "inline-flex",
              alignItems: "center",
              gap: "0.38rem",
              fontSize: "0.82em",
            }}
          >
            <FaQuestionCircle style={{ color: "var(--md-accent)" }} />
            <span>{showGuide ? guide.hideLabel : guide.buttonLabel}</span>
          </DialogButton>
        </Focusable>

        {/* View switcher pills (All / Albums / Artists) */}
        <Focusable style={{ display: "flex", alignItems: "center", gap: "0.35rem", marginLeft: "auto" }}>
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
                padding: "0.3rem 0.72rem",
                fontSize: "0.82em",
                fontWeight: 600,
                display: "inline-flex",
                alignItems: "center",
                gap: "0.35rem",
                whiteSpace: "nowrap",
              }}
            >
              {item.icon}
              <span>{item.label}</span>
            </Focusable>
          ))}
        </Focusable>
      </div>

      {/* SteamOS-style Quick Storage Device Pills (Internal Drive + TF/microSD Card) */}
      <Focusable
        flow-children="row"
        style={{
          display: "flex",
          alignItems: "center",
          gap: "0.65rem",
          flexWrap: "wrap",
          flexShrink: 0,
        }}
      >
        {storages.map((dev) => {
          const active = roots.includes(dev.path);
          const isSd = dev.kind === "sdcard";
          const title =
            dev.kind === "internal"
              ? guide.internalDriveLabel
              : dev.label || guide.tfCardLabel;
          const subtitle =
            dev.total_bytes > 0
              ? guide.storageFreeOf(fmtStorageSize(dev.free_bytes), fmtStorageSize(dev.total_bytes))
              : dev.path;
          return (
            <Focusable
              key={dev.id}
              className="dm-interactive"
              {...tapActivate(() => toggleStorageRoot(dev))}
              onSecondaryButton={active ? () => removeRoot(dev.path) : undefined}
              onSecondaryActionDescription={active ? t("removeFolder") : undefined}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.68rem",
                padding: "0.48rem 1.05rem",
                borderRadius: theme.radiusPill,
                background: active ? "#eef1f6" : theme.surface2,
                color: active ? "#14171f" : theme.text,
                border: active
                  ? "1px solid rgba(255, 255, 255, 0.9)"
                  : `1px solid ${theme.outline}`,
                boxShadow: active ? "0 6px 18px rgba(0, 0, 0, 0.32)" : "none",
                cursor: "pointer",
                flexShrink: 0,
              }}
            >
              {isSd ? (
                <FaSdCard
                  style={{
                    fontSize: "1.25em",
                    color: active ? "#1e232d" : "var(--md-accent)",
                    flexShrink: 0,
                  }}
                />
              ) : dev.kind === "internal" ? (
                <FaHdd
                  style={{
                    fontSize: "1.18em",
                    color: active ? "#1e232d" : theme.textDim,
                    flexShrink: 0,
                  }}
                />
              ) : (
                <FaServer
                  style={{
                    fontSize: "1.12em",
                    color: active ? "#1e232d" : "var(--md-accent)",
                    flexShrink: 0,
                  }}
                />
              )}
              <div style={{ display: "flex", flexDirection: "column", minWidth: 0, lineHeight: 1.24 }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.35rem",
                    fontSize: "0.86em",
                    fontWeight: 700,
                    whiteSpace: "nowrap",
                  }}
                >
                  <span>{title}</span>
                  {active && <FaCheckCircle style={{ fontSize: "0.82em", color: "#22a055" }} />}
                </div>
                <span
                  style={{
                    fontSize: "0.71em",
                    color: active ? "rgba(20, 23, 31, 0.72)" : theme.textDim,
                    fontVariantNumeric: "tabular-nums",
                    whiteSpace: "nowrap",
                  }}
                >
                  {subtitle}
                </span>
              </div>
            </Focusable>
          );
        })}

        {!storages.some((d) => d.kind === "sdcard") && (
          <Focusable
            className="dm-interactive"
            {...tapActivate(() => void addRoot("/run/media"))}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.65rem",
              padding: "0.48rem 1rem",
              borderRadius: theme.radiusPill,
              background: theme.surface2,
              color: theme.text,
              border: `1px solid ${theme.outline}`,
              cursor: "pointer",
              flexShrink: 0,
            }}
          >
            <FaSdCard style={{ fontSize: "1.22em", color: "var(--md-accent)", flexShrink: 0 }} />
            <div style={{ display: "flex", flexDirection: "column", lineHeight: 1.24 }}>
              <span style={{ fontSize: "0.86em", fontWeight: 700, whiteSpace: "nowrap" }}>
                {guide.tfCardLabel}
              </span>
              <span style={{ fontSize: "0.71em", color: theme.textDim, whiteSpace: "nowrap" }}>
                {guide.tfCardMissing}
              </span>
            </div>
          </Focusable>
        )}

        {songs && songs.length > 0 && (
          <span
            style={{
              color: theme.textDim,
              fontSize: "0.8em",
              fontVariantNumeric: "tabular-nums",
              marginLeft: "auto",
            }}
          >
            {filteredSongs.length} {t("localTrackCount")}
          </span>
        )}
      </Focusable>

      {/* Extra custom folder / NAS chips (storage pill roots are already shown above) */}
      {roots.some((r) => !storages.some((d) => d.path === r)) && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.5rem",
            flexShrink: 0,
            flexWrap: "wrap",
          }}
        >
          {roots
            .filter((r) => !storages.some((d) => d.path === r))
            .map((root) => (
              <Focusable
                key={root}
                className="dm-interactive dm-chip"
                {...tapActivate(() => removeRoot(root))}
                onSecondaryButton={() => removeRoot(root)}
                onSecondaryActionDescription={t("removeFolder")}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.4rem",
                  padding: "0.24rem 0.65rem",
                  fontSize: "0.8em",
                  maxWidth: 260,
                }}
              >
                {isNasPath(root) ? (
                  <FaServer style={{ color: "var(--md-accent)", flexShrink: 0 }} />
                ) : (
                  <FaFolderOpen style={{ color: "var(--md-accent)", flexShrink: 0 }} />
                )}
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {folderLabel(root)}
                </span>
                <FaTimes style={{ fontSize: "0.75em", opacity: 0.65, flexShrink: 0 }} />
              </Focusable>
            ))}
        </div>
      )}

      {showGuide && (
        <div
          style={{
            padding: "0.8rem 0.95rem",
            borderRadius: theme.radius,
            background: theme.surface1,
            border: `1px solid ${theme.outline}`,
            display: "flex",
            flexDirection: "column",
            gap: "0.45rem",
            flexShrink: 0,
            maxHeight: "42%",
            overflowY: "auto",
            fontSize: "0.8em",
            lineHeight: 1.48,
          }}
        >
          <div style={{ color: theme.text, fontWeight: 700 }}>{guide.formatsTitle}</div>
          <div style={{ color: "var(--md-accent)", fontWeight: 600 }}>{guide.formatsBody}</div>
          <div style={{ color: theme.textDim }}>{guide.lyricsCoverHint}</div>
          <div style={{ color: "#ffbf75" }}>{guide.encryptedHint}</div>
          <div style={{ color: theme.text, fontWeight: 700, marginTop: "0.3rem" }}>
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
                padding: step.includes("sudo mount") ? "0.38rem 0.55rem" : undefined,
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
