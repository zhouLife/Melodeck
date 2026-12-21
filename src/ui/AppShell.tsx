// Shared handheld AppShell: floating Material You dark pill top bar + full-width content region.
// Designed for Steam Deck 7-inch Game Mode (~854x534 CSS viewport):
//  - Compact single-row pill nav with sculpted L1/R1 shoulder keycaps + active dynamic accent pill
//  - Right-side compact NowPlayingBadge (rounded cover + animated EQ) — pure display, never traps focus
//  - Root Focusable binds L1/R1 tab cycling, Start blind play/pause, and Y queue drawer

import { Focusable, GamepadButton } from "@decky/ui";
import {
  createContext,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
  TouchEvent as ReactTouchEvent,
  useContext,
  useRef,
  useState,
} from "react";
import { FaMusic, FaVolumeMute, FaVolumeUp } from "react-icons/fa";

import { t } from "../i18n";
import { openQueueOverlay } from "../overlays/QueueOverlay";
import { setVolume, togglePlay, usePlayer } from "../player/usePlayer";
import { CoverArt } from "./CoverArt";
import { cancelInitialFocus, createPageFocusState, cyclePage, selectPage } from "./pageFocus";
import { tapActivate } from "./tapActivate";
import { theme } from "./theme";

export type AppTab = {
  id: string;
  title: string;
  content: ReactNode;
  focusTabFallback?: boolean;
};

type AppShellProps = {
  name: string;
  accent: string;
  tabs: AppTab[];
  showBrand?: boolean;
};

export function useTabCycle<T extends { id: string }>(tabs: T[], initialFocus = true) {
  const [state, setState] = useState(() => createPageFocusState(tabs[0].id, initialFocus));
  return {
    idx: Math.max(
      0,
      tabs.findIndex((tab) => tab.id === state.activeId)
    ),
    allowInitialFocus: state.allowInitialFocus,
    cycle: (d: -1 | 1) => setState((s) => cyclePage(s, tabs, d)),
    select: (id: string) => setState((s) => selectPage(s, id)),
    cancelInitialFocus: () => setState(cancelInitialFocus),
  };
}

export function usePlaybackShortcuts() {
  const { current } = usePlayer();
  return {
    onMenuButton: () => {
      if (current) togglePlay();
    },
    onMenuActionDescription: current ? t("playPause") : undefined,
    onOptionsButton: () => {
      if (current) openQueueOverlay();
    },
    onOptionsActionDescription: current ? t("queueTitle") : undefined,
  };
}

export function AppShell({ name, accent, tabs, showBrand = true }: AppShellProps) {
  const { idx, allowInitialFocus, cycle, select, cancelInitialFocus } = useTabCycle(tabs);
  const shortcuts = usePlaybackShortcuts();

  return (
    <Focusable
      style={{
        display: "flex",
        flexDirection: "column",
        flexGrow: 1,
        minWidth: 0,
        minHeight: 0,
        gap: "0.85rem",
      }}
      onButtonDown={(evt) => {
        const detail = evt?.detail;
        if (!detail || detail.is_repeat) return;
        if (detail.button === GamepadButton.BUMPER_LEFT) cycle(-1);
        else if (detail.button === GamepadButton.BUMPER_RIGHT) cycle(1);
        else cancelInitialFocus();
      }}
      {...shortcuts}
    >
      <AppHeader
        name={name}
        accent={accent}
        tabs={tabs}
        activeId={tabs[idx].id}
        allowInitialFocus={allowInitialFocus}
        showBrand={showBrand}
        onSelect={select}
      />
      <PageAutoFocusContext.Provider value={allowInitialFocus}>
        <div style={{ flexGrow: 1, minHeight: 0, minWidth: 0, display: "flex" }}>
          {tabs[idx].content}
        </div>
      </PageAutoFocusContext.Provider>
    </Focusable>
  );
}

type AppHeaderProps = {
  name: string;
  accent: string;
  tabs: AppTab[];
  activeId: string;
  allowInitialFocus: boolean;
  showBrand: boolean;
  onSelect: (id: string) => void;
};

function HeaderVolume({ wide }: { wide: boolean }) {
  const { volume } = usePlayer();
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const lastNonZeroRef = useRef(volume > 0 ? volume : 0.8);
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
    if (muted) {
      setVolume(lastNonZeroRef.current > 0 ? lastNonZeroRef.current : 0.8);
    } else {
      lastNonZeroRef.current = clampedVol;
      setVolume(0);
    }
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    draggingRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    applyClientX(e.clientX);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    e.stopPropagation();
    applyClientX(e.clientX);
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    e.stopPropagation();
    draggingRef.current = false;
  };

  const onTouchStart = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 0) return;
    e.stopPropagation();
    draggingRef.current = true;
    applyClientX(e.touches[0].clientX);
  };

  const onTouchMove = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (!draggingRef.current || e.touches.length === 0) return;
    e.stopPropagation();
    applyClientX(e.touches[0].clientX);
  };

  const onTouchEnd = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    e.stopPropagation();
    draggingRef.current = false;
  };

  const onTrackClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    applyClientX(e.clientX);
  };

  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "0.45rem",
        padding: "0.2rem 0.35rem",
        borderRadius: theme.radiusPill,
        background: "transparent",
        border: "none",
        flexShrink: 0,
      }}
    >
      <Focusable
        className="dm-interactive dm-media-btn"
        aria-label={t("volume")}
        {...tapActivate(toggleMute)}
        style={{
          width: 28,
          height: 28,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: "50%",
          cursor: "pointer",
          flexShrink: 0,
        }}
      >
        {muted ? (
          <FaVolumeMute style={{ color: theme.textMuted, fontSize: "0.95em" }} />
        ) : (
          <FaVolumeUp style={{ color: theme.textDim, fontSize: "0.95em" }} />
        )}
      </Focusable>

      <Focusable
        className="dm-interactive dm-slider dm-slider-compact"
        aria-label={`${t("volume")} ${volPct}%`}
        // Keep Focusable in D-pad navigation tree without letting tap release overwrite volume to 0/80%.
        onActivate={() => {}}
        {...{
          onGamepadDirection: (evt: { detail?: { button?: number } }) => {
            const b = evt?.detail?.button;
            if (b === GamepadButton.DIR_LEFT) setVolume(Math.max(0, Math.round((clampedVol - 0.05) * 100) / 100));
            else if (b === GamepadButton.DIR_RIGHT) setVolume(Math.min(1, Math.round((clampedVol + 0.05) * 100) / 100));
            else return false;
            return true;
          },
        }}
        style={{
          display: "inline-flex",
          alignItems: "center",
          padding: "0.3rem 0.1rem",
          borderRadius: theme.radiusPill,
          background: "transparent",
          border: "none",
          flexShrink: 0,
        }}
      >
        <div
          ref={trackRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
          onTouchCancel={onTouchEnd}
          onClick={onTrackClick}
          style={{
            width: wide ? 156 : 108,
            padding: "12px 0",
            margin: "-12px 0",
            flexShrink: 0,
            cursor: "pointer",
            touchAction: "none",
          }}
        >
          <div className="dm-slider-track">
            <div className="dm-slider-fill" style={{ width: `${volPct}%` }} />
            <div className="dm-slider-thumb" style={{ left: `${volPct}%` }} />
          </div>
        </div>
      </Focusable>

      <span
        style={{
          color: theme.textDim,
          fontSize: "0.8em",
          fontWeight: 600,
          fontVariantNumeric: "tabular-nums",
          minWidth: "2.6em",
          textAlign: "right",
          flexShrink: 0,
        }}
      >
        {volPct}%
      </span>
    </div>
  );
}

function AppHeader({
  name,
  accent,
  tabs,
  activeId,
  allowInitialFocus,
  showBrand,
  onSelect,
}: AppHeaderProps) {
  const compactTabs = tabs.length >= 5;
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: compactTabs ? "0.45rem" : "0.65rem",
        flexShrink: 0,
        padding: "0.38rem 0.7rem",
        borderRadius: theme.radiusPill,
        background: "var(--md-surface-1)",
        border: "1px solid var(--md-outline)",
      }}
    >
      {/* Wide touch- & gamepad-friendly top-left volume slider (aligned with Steam Deck physical volume rocker) */}
      <HeaderVolume wide={!compactTabs} />

      {showBrand && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.35rem",
            paddingLeft: "0.1rem",
            flexShrink: 0,
          }}
        >
          <FaMusic style={{ color: accent, fontSize: "0.8em" }} />
          <span
            style={{
              color: theme.textDim,
              fontWeight: 600,
              fontSize: compactTabs ? "0.8em" : "0.84em",
              whiteSpace: "nowrap",
            }}
          >
            {name}
          </span>
        </div>
      )}

      {/* Unified L1 + Tabs + R1 navigation cluster so shoulder keycaps sit right beside the tabs */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: compactTabs ? "0.35rem" : "0.55rem",
          flexGrow: 1,
          minWidth: 0,
        }}
      >
        <Chip>L1</Chip>

        <Focusable
          style={{
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            gap: compactTabs ? "0.2rem" : "0.35rem",
            minWidth: 0,
            overflowX: "auto",
          }}
        >
          {tabs.map((tab) => {
            const active = tab.id === activeId;
            return (
              <TabPill
                key={`${tab.id}:${active ? "active" : "inactive"}:${
                  tab.focusTabFallback ? "fallback" : "content"
                }`}
                title={tab.title}
                active={active}
                compact={compactTabs}
                autoFocus={active && !!tab.focusTabFallback && allowInitialFocus}
                onActivate={() => onSelect(tab.id)}
              />
            );
          })}
        </Focusable>

        <Chip>R1</Chip>
      </div>

      {activeId !== "nowplaying" && <NowPlayingBadge />}
    </div>
  );
}

function TabPill({
  title,
  active,
  compact,
  autoFocus,
  onActivate,
}: {
  title: string;
  active: boolean;
  compact?: boolean;
  autoFocus: boolean;
  onActivate: () => void;
}) {
  return (
    <Focusable
      className="dm-interactive dm-pill"
      data-active={active ? "true" : "false"}
      {...tapActivate(onActivate)}
      {...(autoFocus ? ({ autoFocus: true } as object) : {})}
      style={{
        padding: compact ? "0.3rem 0.65rem" : "0.34rem 0.9rem",
        whiteSpace: "nowrap",
        fontSize: compact ? "0.83em" : "0.88em",
        lineHeight: 1.2,
      }}
    >
      {title}
    </Focusable>
  );
}

const PageAutoFocusContext = createContext(true);

export function usePageAutoFocus() {
  return useContext(PageAutoFocusContext);
}

// Sculpted Steam Deck gamepad shoulder/trigger keycap badge
export function Chip({ children }: { children: ReactNode }) {
  return <span className="dm-keycap">{children}</span>;
}

function NowPlayingBadge() {
  const { current, playing } = usePlayer();
  if (!current || !current.name) return null;
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: "0.45rem",
        padding: "0.18rem 0.6rem 0.18rem 0.22rem",
        borderRadius: theme.radiusPill,
        background: "color-mix(in oklab, var(--md-accent) 12%, transparent)",
        flexShrink: 0,
      }}
    >
      <CoverArt src={current.cover} size={22} radius={6} style={{ border: "none" }} />
      <EqBars playing={playing} color="var(--md-accent)" />
    </div>
  );
}

export function EqBars({ playing, color }: { playing: boolean; color: string }) {
  const heights = ["42%", "85%", "60%", "95%"];
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 2, height: 12, flexShrink: 0 }}>
      {heights.map((h, i) => (
        <span
          key={i}
          style={{
            width: 2,
            height: playing ? h : "28%",
            borderRadius: 99,
            background: color,
            opacity: playing ? 0.95 : 0.55,
            animation: playing ? `dmEq 0.95s ease-in-out ${i * 0.16}s infinite` : "none",
          }}
        />
      ))}
    </div>
  );
}
