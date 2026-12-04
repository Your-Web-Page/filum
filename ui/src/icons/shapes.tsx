// One small drawing per shape the Shape tool draws, so the picker shows the
// shapes themselves instead of a list of names.

import type { ShapeKind } from "../lib/shapeOps";

const stroke = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.4,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

function Glyph({ kind }: { kind: ShapeKind }) {
  switch (kind) {
    case "rect":
      return <rect x="2.2" y="3.6" width="11.6" height="8.8" rx="0.4" {...stroke} />;
    case "polygon":
      return <path d="M8 2.2 13.2 5.1 V10.9 L8 13.8 2.8 10.9 V5.1 Z" {...stroke} />;
    case "star":
      return <path d="M8 1.9 9.85 6.05 14.4 6.5 11 9.35 11.95 13.8 8 11.55 4.05 13.8 5 9.35 1.6 6.5 6.15 6.05 Z" {...stroke} />;
    case "heart":
      return <path d="M8 13.6 C3.6 10.6 2.2 8.6 2.2 6.7 A2.9 2.9 0 0 1 8 5.3 A2.9 2.9 0 0 1 13.8 6.7 C13.8 8.6 12.4 10.6 8 13.6 Z" {...stroke} />;
    case "cross":
      return <path d="M6.1 2.2 H9.9 V6.1 H13.8 V9.9 H9.9 V13.8 H6.1 V9.9 H2.2 V6.1 H6.1 Z" {...stroke} />;
    case "arrow":
      return <path d="M8 2.2 13.4 7.6 H10.2 V13.8 H5.8 V7.6 H2.6 Z" {...stroke} />;
    case "lightning":
      return <path d="M9.7 2.2 4.6 9.3 H7.6 L6.3 13.8 11.4 6.7 H8.4 Z" {...stroke} />;
    case "teardrop":
      return <path d="M8 2.2 C8 2.2 13.2 7.7 13.2 10.2 A5.2 5.2 0 0 1 2.8 10.2 C2.8 7.7 8 2.2 8 2.2 Z" {...stroke} />;
    case "moon":
      return <path d="M10.4 2.2 A5.8 5.8 0 1 0 10.4 13.8 A4.8 4.8 0 1 1 10.4 2.2 Z" {...stroke} />;
    case "gear":
      return (
        <>
          <circle cx="8" cy="8" r="3.3" {...stroke} />
          <path
            d="M8 2.1 V4.2 M8 11.8 V13.9 M2.1 8 H4.2 M11.8 8 H13.9 M3.8 3.8 5.3 5.3 M10.7 10.7 12.2 12.2 M12.2 3.8 10.7 5.3 M5.3 10.7 3.8 12.2"
            {...stroke}
          />
        </>
      );
    case "flower":
      return (
        <>
          <circle cx="8" cy="8" r="1.6" {...stroke} />
          <circle cx="8" cy="3.9" r="1.9" {...stroke} />
          <circle cx="12.1" cy="6.8" r="1.9" {...stroke} />
          <circle cx="10.5" cy="11.6" r="1.9" {...stroke} />
          <circle cx="5.5" cy="11.6" r="1.9" {...stroke} />
          <circle cx="3.9" cy="6.8" r="1.9" {...stroke} />
        </>
      );
  }
}

/** The drawing of one shape, at icon size. */
export function ShapeGlyph({ kind, size = 18 }: { kind: ShapeKind; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      <Glyph kind={kind} />
    </svg>
  );
}
