import { useMemo } from "react";

// Standard Code 128 bar-space widths (0..106)
const CODE128_PATTERNS: string[] = [
  "212222","222122","222221","121223","121322","131222","122213","122312","132212","221213",
  "221312","231212","112232","122132","122231","113222","123122","123221","223211","221132",
  "221231","213212","223112","312131","311222","321122","321221","312212","322112","322211",
  "212123","212321","232121","111323","131123","131321","112313","132113","132311","211313",
  "231113","231311","112133","112331","132131","113123","113321","133121","313121","211331",
  "231131","213113","213311","213131","311123","311321","331121","312113","312311","332111",
  "314111","221411","431111","111224","111422","121124","121421","141122","141221","112214",
  "112412","122114","122411","142112","142211","241211","221114","413111","241112","134111",
  "111242","121142","121241","114212","124112","124211","411212","421112","421211","212141",
  "214121","412121","111143","111341","131141","114113","114311","411113","411311","113141",
  "114131","311141","411131","211412","211214","211232","2331112"
];

function encodeCode128B(value: string): { bars: Array<{ x: number; w: number }>; totalWidth: number } {
  const clean = value.replace(/[^\x20-\x7E]/g, "") || "000000";
  const codes: number[] = [104]; // Start B
  let checksum = 104;

  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i) - 32;
    codes.push(code);
    checksum += code * (i + 1);
  }
  codes.push(checksum % 103);
  codes.push(106); // Stop

  const bars: Array<{ x: number; w: number }> = [];
  let cursor = 0;

  for (const sym of codes) {
    const pattern = CODE128_PATTERNS[sym] ?? CODE128_PATTERNS[0];
    for (let j = 0; j < pattern.length; j++) {
      const width = Number(pattern[j]);
      if (j % 2 === 0) {
        bars.push({ x: cursor, w: width });
      }
      cursor += width;
    }
  }

  return { bars, totalWidth: cursor };
}

interface Code128BarcodeProps {
  value: string;
  height?: number;
  showText?: boolean;
  className?: string;
}

export function Code128Barcode({
  value,
  height = 42,
  showText = true,
  className,
}: Code128BarcodeProps) {
  const { bars, totalWidth } = useMemo(() => encodeCode128B(value), [value]);

  return (
    <div className={className}>
      <svg
        viewBox={`-6 0 ${totalWidth + 12} ${height}`}
        className="w-full h-auto max-h-12"
        role="img"
        aria-label={`Code 128 barcode ${value}`}
      >
        <rect x={-6} y={0} width={totalWidth + 12} height={height} fill="#ffffff" />
        {bars.map((bar, idx) => (
          <rect
            key={idx}
            x={bar.x}
            y={2}
            width={bar.w}
            height={height - 4}
            fill="#17261E"
          />
        ))}
      </svg>
      {showText && (
        <div className="text-center text-[11px] font-mono tracking-[0.18em] text-ink-secondary mt-0.5">
          {value}
        </div>
      )}
    </div>
  );
}
