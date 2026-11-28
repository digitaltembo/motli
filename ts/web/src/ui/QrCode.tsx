import { useMemo } from "react";
import { encode } from "uqr";

/**
 * A QR code for a link, drawn as one SVG path. It's always dark on light, with a quiet zone
 * around it, whatever the theme: many phones' cameras can't read one the other way round
 */
export function QrCode({ text, label }: { text: string; label: string }) {
  const { size, path } = useMemo(() => {
    // medium error correction, so a glare on a screen across the room doesn't spoil it
    const qr = encode(text, { ecc: "M", border: 4 });
    let d = "";
    qr.data.forEach((row, y) =>
      row.forEach((dark, x) => {
        if (dark) {
          d += `M${x} ${y}h1v1h-1z`;
        }
      }),
    );
    return { size: qr.size, path: d };
  }, [text]);
  return (
    <svg
      className="qr-code"
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
    >
      <rect width={size} height={size} fill="#ffffff" />
      <path d={path} fill="#0b1a26" />
    </svg>
  );
}
