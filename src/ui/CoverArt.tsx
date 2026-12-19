// Crisp Material You artwork container with graceful fallback icon when cover art is missing.

import { CSSProperties, useEffect, useState } from "react";
import { FaCompactDisc, FaMusic, FaUser } from "react-icons/fa";

import { useResolvedCover } from "./localCover";
import { theme } from "./theme";

export function CoverArt({
  src,
  size,
  radius = theme.radiusSm,
  kind = "music",
  style,
}: {
  src?: string;
  size?: number | string;
  radius?: number | string;
  kind?: "music" | "album" | "artist";
  style?: CSSProperties;
}) {
  const resolved = useResolvedCover(src);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setBroken(false);
  }, [resolved]);

  const showImg = !!resolved && !broken;
  const Icon = kind === "artist" ? FaUser : kind === "album" ? FaCompactDisc : FaMusic;

  const boxStyle: CSSProperties = {
    width: size ?? "100%",
    height: size ?? undefined,
    aspectRatio: size ? undefined : "1",
    borderRadius: radius,
    overflow: "hidden",
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background:
      "linear-gradient(145deg, color-mix(in oklab, var(--md-accent, #a8c7fa) 22%, #232a36), #171c25)",
    color: "color-mix(in oklab, var(--md-accent, #a8c7fa) 75%, #e8ecf4)",
    border: `1px solid ${theme.outline}`,
    boxSizing: "border-box",
    ...style,
  };

  if (showImg) {
    return (
      <img
        src={resolved}
        loading="lazy"
        decoding="async"
        onError={() => setBroken(true)}
        style={{
          ...boxStyle,
          display: "block",
          objectFit: "cover",
        }}
        alt=""
      />
    );
  }

  const iconSize = typeof size === "number" ? Math.max(14, Math.round(size * 0.38)) : "1.8em";

  return (
    <div style={boxStyle} aria-hidden="true">
      <Icon style={{ fontSize: iconSize, opacity: 0.85 }} />
    </div>
  );
}
