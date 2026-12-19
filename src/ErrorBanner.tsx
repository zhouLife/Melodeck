import { DialogButton } from "@decky/ui";
import { FaExclamationCircle, FaTimes } from "react-icons/fa";

import { type ErrorScope, useError } from "./errors";
import { theme } from "./ui/theme";

// Material You tonal error banner with icon + high-contrast text (never color alone).
export function ErrorBanner({ scope = "page" }: { scope?: ErrorScope }) {
  const [msg, clear] = useError(scope);
  if (!msg) return null;
  return (
    <div
      role="alert"
      style={{
        display: "flex",
        alignItems: "center",
        gap: "0.65rem",
        margin: "0 0 0.65rem",
        padding: "0.6rem 0.85rem",
        borderRadius: 14,
        background: "rgba(255, 137, 125, 0.14)",
        border: "1px solid rgba(255, 137, 125, 0.45)",
        color: theme.text,
      }}
    >
      <FaExclamationCircle style={{ color: "#ff897d", fontSize: "1.05em", flexShrink: 0 }} aria-hidden="true" />
      <div style={{ flexGrow: 1, whiteSpace: "pre-wrap", fontSize: "0.86em", lineHeight: 1.4 }}>{msg}</div>
      <DialogButton
        className="dm-interactive dm-btn-tonal"
        aria-label="Dismiss error"
        style={{ minWidth: 0, width: 36, height: 36, padding: 0, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}
        onClick={clear}
      >
        <FaTimes />
      </DialogButton>
    </div>
  );
}
