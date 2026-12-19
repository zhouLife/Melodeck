// Material You secondary filter tab strip with L2/R2 handheld trigger keycaps & count badges.

import { Focusable, GamepadButton } from "@decky/ui";
import { ReactNode } from "react";

import { Chip, useTabCycle } from "./AppShell";
import { tapActivate } from "./tapActivate";
import { theme } from "./theme";

export type SecTab = { id: string; title: string; count?: number; content: ReactNode };

type SecondaryTabsProps = {
  tabs: SecTab[];
  initialFocus?: boolean;
};

export function SecondaryTabs({ tabs, initialFocus = false }: SecondaryTabsProps) {
  const { idx, allowInitialFocus, cycle, select } = useTabCycle(tabs, initialFocus);

  return (
    <Focusable
      onButtonDown={(evt) => {
        const detail = evt?.detail;
        if (!detail || detail.is_repeat) return;
        if (detail.button === GamepadButton.TRIGGER_LEFT) cycle(-1);
        else if (detail.button === GamepadButton.TRIGGER_RIGHT) cycle(1);
      }}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "0.75rem",
        flexGrow: 1,
        minWidth: 0,
        minHeight: 0,
      }}
    >
      <SecondaryTabRow
        tabs={tabs}
        activeId={tabs[idx].id}
        autoFocusActive={allowInitialFocus}
        onSelect={select}
      />
      <div key={tabs[idx].id} style={{ flexGrow: 1, minHeight: 0, minWidth: 0, display: "flex" }}>
        {tabs[idx].content}
      </div>
    </Focusable>
  );
}

type SecondaryTabRowProps = {
  tabs: SecTab[];
  activeId: string;
  autoFocusActive: boolean;
  onSelect: (id: string) => void;
};

function SecondaryTabRow({ tabs, activeId, autoFocusActive, onSelect }: SecondaryTabRowProps) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexShrink: 0 }}>
      <Chip>L2</Chip>
      <Focusable style={{ display: "flex", gap: "0.45rem", flexGrow: 1, minWidth: 0 }}>
        {tabs.map((tab) => {
          const active = tab.id === activeId;
          return (
            <SecondaryTabPill
              key={`${tab.id}:${active ? "active" : "inactive"}`}
              tab={tab}
              active={active}
              autoFocus={active && autoFocusActive}
              onActivate={() => onSelect(tab.id)}
            />
          );
        })}
      </Focusable>
      <Chip>R2</Chip>
    </div>
  );
}

function SecondaryTabPill({
  tab,
  active,
  autoFocus,
  onActivate,
}: {
  tab: SecTab;
  active: boolean;
  autoFocus: boolean;
  onActivate: () => void;
}) {
  return (
    <Focusable
      className="dm-interactive dm-chip"
      data-active={active ? "true" : "false"}
      {...tapActivate(onActivate)}
      {...(autoFocus ? ({ autoFocus: true } as object) : {})}
      style={{
        padding: "0.3rem 0.9rem",
        whiteSpace: "nowrap",
        fontWeight: active ? 700 : 500,
        fontSize: "0.86em",
        display: "inline-flex",
        alignItems: "center",
        gap: "0.4em",
      }}
    >
      <span>{tab.title}</span>
      {(tab.count ?? 0) > 0 && (
        <span
          style={{
            padding: "0.05em 0.45em",
            borderRadius: theme.radiusPill,
            background: active ? "color-mix(in oklab, var(--md-accent) 22%, transparent)" : theme.surface3,
            fontSize: "0.82em",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {tab.count}
        </span>
      )}
    </Focusable>
  );
}
