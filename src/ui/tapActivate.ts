// Unified activation helper for Steam Deck Game Mode:
// Raw @decky/ui <Focusable> fires `onActivate` on Gamepad A (`vgp_onok`), while touchscreen finger
// taps on SteamOS WebView sometimes only focus the element unless `onClick` is also wired.
// Dedupe window prevents double-firing when both events arrive for a single interaction.

const DEDUPE_MS = 250;

export function tapActivate(fn?: () => void): {
  onActivate?: () => void;
  onClick?: () => void;
} {
  if (!fn) return {};
  let last = 0;
  const fire = () => {
    const now = Date.now();
    if (now - last < DEDUPE_MS) return;
    last = now;
    fn();
  };
  return { onActivate: fire, onClick: fire };
}
