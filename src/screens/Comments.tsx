// Material You Hot Comments View (NCM NowPlaying X toggle).

import { Focusable, GamepadButton } from "@decky/ui";
import { useRef } from "react";
import { FaThumbsUp } from "react-icons/fa";

import { api } from "../api";
import { fmtCount, t } from "../i18n";
import { CoverArt } from "../ui/CoverArt";
import { theme } from "../ui/theme";
import { unwrapList, useAsync } from "../ui/useAsync";

const stripTofu = (s: string) =>
  s.replace(/[\u{FE0F}\u{200D}\u{E000}-\u{F8FF}\u{1FA00}-\u{1FFFF}]/gu, "");

export function CommentsView({ songId }: { songId: string }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const comments = useAsync(() => unwrapList(api.getComments(songId), (r) => r.comments), [songId]);

  if (comments === null) {
    return (
      <div style={{ flexGrow: 1, display: "flex" }}>
        <div style={{ margin: "auto", color: theme.textDim }}>{t("loading")}</div>
      </div>
    );
  }
  if (comments.length === 0) {
    return (
      <div style={{ flexGrow: 1, display: "flex" }}>
        <div style={{ margin: "auto", color: theme.textDim }}>{t("noComments")}</div>
      </div>
    );
  }
  return (
    <Focusable
      className="dm-scroll"
      onActivate={() => {}}
      ref={boxRef as never}
      {...({
        onGamepadDirection: (evt: { detail?: { button?: number } }) => {
          const b = evt?.detail?.button;
          if (b === GamepadButton.DIR_UP) boxRef.current?.scrollBy({ top: -110 });
          else if (b === GamepadButton.DIR_DOWN) boxRef.current?.scrollBy({ top: 110 });
          else return false;
          return true;
        },
      } as object)}
      style={{
        flexGrow: 1,
        minWidth: 0,
        height: "100%",
        overflowY: "auto",
        display: "flex",
        flexDirection: "column",
        gap: "0.65rem",
        paddingRight: "0.35rem",
      }}
    >
      {comments.map((c) => (
        <div
          key={c.id}
          style={{
            display: "flex",
            gap: "0.65rem",
            padding: "0.65rem 0.75rem",
            borderRadius: 14,
            background: theme.surface2,
            border: `1px solid ${theme.outline}`,
          }}
        >
          <CoverArt src={c.avatar} size={30} radius="50%" kind="artist" />
          <div style={{ minWidth: 0, flexGrow: 1 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
              <span style={{ color: theme.textDim, fontSize: "0.78em", fontWeight: 600 }}>{c.user}</span>
              {c.likes > 0 && (
                <span
                  style={{
                    color: "var(--md-accent)",
                    fontSize: "0.72em",
                    fontWeight: 600,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.3em",
                    padding: "0.1em 0.5em",
                    borderRadius: theme.radiusPill,
                    background: "var(--md-accent-container)",
                  }}
                >
                  <FaThumbsUp /> {fmtCount(c.likes)}
                </span>
              )}
            </div>
            <div style={{ color: theme.text, fontSize: "0.9em", lineHeight: 1.48, marginTop: "0.25rem" }}>
              {stripTofu(c.content)}
            </div>
          </div>
        </div>
      ))}
    </Focusable>
  );
}
