// Material You Dark Handheld LoginGate: guides user to QAM QR login without leaving Game Mode.

import { DialogButton, Focusable, Navigation } from "@decky/ui";
import { ReactNode, useEffect, useState } from "react";
import { FaUserLock } from "react-icons/fa";

import { LoginStatus, api, onLogin } from "../api";
import { t } from "../i18n";
import { usePageAutoFocus } from "./AppShell";
import { theme } from "./theme";

export function LoginGate({ children }: { children: ReactNode }) {
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const initialFocus = usePageAutoFocus();

  useEffect(() => {
    let alive = true;
    const check = () =>
      api
        .getProvider()
        .then((s) => alive && setLoggedIn(s.loggedIn))
        .catch(() => alive && setLoggedIn(false));
    check();
    const off = onLogin((e) => {
      if (e.type === LoginStatus.Done) check();
    });
    return () => {
      alive = false;
      off();
    };
  }, []);

  if (loggedIn) return <>{children}</>;
  if (loggedIn === null) {
    return <div style={{ margin: "auto", color: theme.textDim }}>{t("loading")}</div>;
  }
  return (
    <Focusable
      style={{
        margin: "auto",
        maxWidth: 420,
        padding: "1.6rem 1.8rem",
        borderRadius: theme.radiusLg,
        background: theme.surface1,
        border: `1px solid ${theme.outline}`,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        textAlign: "center",
        gap: "0.9rem",
      }}
    >
      <div
        style={{
          width: 56,
          height: 56,
          borderRadius: 18,
          background: "var(--md-accent-container)",
          color: "var(--md-accent)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: "1.5em",
        }}
      >
        <FaUserLock />
      </div>
      <div style={{ color: theme.text, fontSize: "0.95em", lineHeight: 1.45 }}>
        {t("errNotLoggedIn")}
      </div>
      <DialogButton
        className="dm-interactive dm-btn-primary"
        {...(initialFocus ? ({ autoFocus: true } as object) : {})}
        style={{ minWidth: 0, width: "auto", padding: "0.5rem 1.4rem" }}
        onClick={() => Navigation.OpenQuickAccessMenu()}
      >
        {t("openQam")}
      </DialogButton>
    </Focusable>
  );
}
