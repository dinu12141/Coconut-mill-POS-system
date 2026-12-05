import { useMemo, useRef, useState, type MouseEvent } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { cn, formatLKR } from "@/lib/utils";

export interface DailyPnlPoint {
  date: string; // YYYY-MM-DD
  dateLabel: string; // e.g. Jul 15, 2026
  monthKey: string; // e.g. Jul
  revenueLkr: number;
  costsLkr: number;
  netLkr: number;
  isCurrent?: boolean;
}

interface ProfitLossChartProps {
  points: DailyPnlPoint[];
}

const MONTH_TABS = ["All", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
type MonthFilter = (typeof MONTH_TABS)[number];

/** Build a smooth Catmull-Rom cubic bezier SVG path through points. */
function buildSmoothPath(pts: Array<{ x: number; y: number }>): string {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  if (pts.length === 2) {
    return `M ${pts[0].x} ${pts[0].y} L ${pts[1].x} ${pts[1].y}`;
  }

  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export function ProfitLossChart({ points }: ProfitLossChartProps) {
  const [selectedMonth, setSelectedMonth] = useState<MonthFilter>("All");
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const visiblePoints = useMemo(() => {
    if (selectedMonth === "All") return points;
    return points.filter((p) => p.monthKey === selectedMonth);
  }, [points, selectedMonth]);

  // Spacious 960x340 canvas so points spread wide with plenty of breathing room
  const width = 960;
  const height = 340;
  const padLeft = 68;
  const padRight = 32;
  const padTop = 28;
  const padBottom = 42;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const nets = visiblePoints.map((p) => p.netLkr);
  const rawMin = Math.min(0, ...nets);
  const rawMax = Math.max(0, ...nets);
  const padding = Math.max(3000, Math.round((rawMax - rawMin) * 0.18));
  const minVal = rawMin < 0 ? rawMin - padding : -4000;
  const maxVal = rawMax + padding;
  const span = Math.max(1, maxVal - minVal);

  const xFor = (idx: number) =>
    visiblePoints.length <= 1
      ? padLeft + plotW / 2
      : padLeft + (idx / (visiblePoints.length - 1)) * plotW;

  const yFor = (val: number) => padTop + ((maxVal - val) / span) * plotH;
  const zeroY = yFor(0);

  const coords = useMemo(
    () =>
      visiblePoints.map((p, idx) => ({
        ...p,
        x: xFor(idx),
        y: yFor(p.netLkr),
      })),
    [visiblePoints, maxVal, span]
  );

  const linePath = useMemo(() => buildSmoothPath(coords), [coords]);
  const areaPath = useMemo(() => {
    if (coords.length < 2) return "";
    const first = coords[0];
    const last = coords[coords.length - 1];
    return `${linePath} L ${last.x.toFixed(1)} ${zeroY.toFixed(1)} L ${first.x.toFixed(1)} ${zeroY.toFixed(1)} Z`;
  }, [linePath, coords, zeroY]);

  const handleMouseMove = (e: MouseEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg || coords.length === 0) return;
    const rect = svg.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const clampedX = Math.max(padLeft, Math.min(padLeft + plotW, relX));
    const ratio = (clampedX - padLeft) / plotW;
    const nearestIdx = Math.round(ratio * (coords.length - 1));
    setHoveredIdx(Math.max(0, Math.min(coords.length - 1, nearestIdx)));
  };

  const activePoint =
    hoveredIdx !== null ? coords[hoveredIdx] : null;

  const yTicks = useMemo(() => {
    const topTick = Math.round(maxVal / 1000) * 1000;
    const midPos = Math.round((topTick / 2) / 1000) * 1000;
    const botTick = Math.round(minVal / 1000) * 1000;
    return [topTick, midPos, 0, botTick].filter(
      (v, i, arr) => arr.indexOf(v) === i
    );
  }, [maxVal, minVal]);

  const xLabels = useMemo(() => {
    if (coords.length === 0) return [];
    if (selectedMonth === "All") {
      const seen = new Set<string>();
      return coords
        .filter((pt) => {
          if (seen.has(pt.monthKey)) return false;
          seen.add(pt.monthKey);
          return true;
        })
        .map((pt) => ({ x: pt.x, label: pt.monthKey }));
    }
    return coords.map((pt) => ({
      x: pt.x,
      label: pt.dateLabel.replace(", 2026", "").replace(" (Live)", ""),
    }));
  }, [coords, selectedMonth]);

  const stats = useMemo(() => {
    if (visiblePoints.length === 0) {
      return { periodNet: 0, profitDays: 0, lossDays: 0 };
    }
    let periodNet = 0;
    let profitDays = 0;
    let lossDays = 0;
    for (const p of visiblePoints) {
      periodNet += p.netLkr;
      if (p.netLkr >= 0) profitDays++;
      else lossDays++;
    }
    return { periodNet, profitDays, lossDays };
  }, [visiblePoints]);

  // Percentage coordinates for smooth crisp HTML floating tooltip
  const tooltipLeftPct = activePoint ? (activePoint.x / width) * 100 : 0;
  const tooltipTopPct = activePoint ? (activePoint.y / height) * 100 : 0;
  const flipLeft = tooltipLeftPct > 72;

  return (
    <Card className="p-4 sm:p-6">
      <CardHeader className="p-0 pb-4 sm:pb-5 flex flex-wrap flex-row items-center justify-between gap-3 sm:gap-4">
        <div>
          <CardTitle className="text-base">Profit &amp; loss trend</CardTitle>
          <p className="text-xs text-ink-muted mt-1">
            Tap or hover over the curve to inspect exact date, revenue, and profit or loss
          </p>
        </div>

        {/* Clean Month Filter Pills */}
        <div className="inline-flex flex-wrap rounded-xl bg-surface-muted border border-border p-1 gap-1">
          {MONTH_TABS.map((tab) => {
            const active = selectedMonth === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => {
                  setSelectedMonth(tab);
                  setHoveredIdx(null);
                }}
                className={cn(
                  "px-2.5 sm:px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer",
                  active
                    ? "bg-forest-900 text-white shadow-2xs"
                    : "text-ink-secondary hover:text-ink"
                )}
              >
                {tab}
              </button>
            );
          })}
        </div>
      </CardHeader>

      <CardContent className="p-0 space-y-4 sm:space-y-5">
        {/* Spacious Chart Container */}
        <div className="relative w-full overflow-hidden">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-auto select-none cursor-crosshair"
            onMouseMove={handleMouseMove}
            onClick={handleMouseMove}
            onMouseLeave={() => setHoveredIdx(null)}
            role="img"
            aria-label="Profit and loss curve"
          >
            <defs>
              {/* Clip above Rs. 0 (Green profit region) */}
              <clipPath id="pnl-profit-clip">
                <rect
                  x={padLeft}
                  y={padTop}
                  width={plotW}
                  height={Math.max(0, zeroY - padTop)}
                />
              </clipPath>

              {/* Clip below Rs. 0 (Red loss region) */}
              <clipPath id="pnl-loss-clip">
                <rect
                  x={padLeft}
                  y={zeroY}
                  width={plotW}
                  height={Math.max(0, padTop + plotH - zeroY)}
                />
              </clipPath>

              <linearGradient id="pnl-profit-grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#2E6347" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#2E6347" stopOpacity="0.02" />
              </linearGradient>

              <linearGradient id="pnl-loss-grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#DC2626" stopOpacity="0.04" />
                <stop offset="100%" stopColor="#DC2626" stopOpacity="0.24" />
              </linearGradient>
            </defs>

            {/* Horizontal Grid Lines */}
            {yTicks.map((tick) => {
              const y = yFor(tick);
              const isZero = tick === 0;
              return (
                <g key={tick}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={padLeft + plotW}
                    y2={y}
                    stroke={isZero ? "#DC2626" : "#EAECE7"}
                    strokeWidth={isZero ? 1.25 : 1}
                    strokeDasharray={isZero ? "6 5" : undefined}
                    opacity={isZero ? 0.55 : 1}
                  />
                  <text
                    x={padLeft - 12}
                    y={y + 4}
                    textAnchor="end"
                    fontSize="11"
                    fill={isZero ? "#DC2626" : "#7D8C82"}
                    fontWeight={isZero ? "600" : "400"}
                  >
                    {tick === 0
                      ? "Rs. 0"
                      : `${tick < 0 ? "−" : ""}Rs. ${Math.round(Math.abs(tick) / 1000)}k`}
                  </text>
                </g>
              );
            })}

            {/* X-axis Labels */}
            {xLabels.map((item) => (
              <text
                key={`${item.label}-${item.x}`}
                x={item.x}
                y={height - 10}
                textAnchor="middle"
                fontSize="11.5"
                fontWeight="500"
                fill="#6E7F75"
              >
                {item.label}
              </text>
            ))}

            {/* Soft Area Fills split cleanly at Rs. 0 */}
            {areaPath && (
              <>
                <path
                  d={areaPath}
                  fill="url(#pnl-profit-grad)"
                  clipPath="url(#pnl-profit-clip)"
                />
                <path
                  d={areaPath}
                  fill="url(#pnl-loss-grad)"
                  clipPath="url(#pnl-loss-clip)"
                />
              </>
            )}

            {/* Smooth Green Line above Rs. 0 & Red Line below Rs. 0 */}
            {linePath && (
              <>
                <path
                  d={linePath}
                  fill="none"
                  stroke="#2E6347"
                  strokeWidth={3}
                  strokeLinecap="round"
                  clipPath="url(#pnl-profit-clip)"
                />
                <path
                  d={linePath}
                  fill="none"
                  stroke="#DC2626"
                  strokeWidth={3}
                  strokeLinecap="round"
                  clipPath="url(#pnl-loss-clip)"
                />
              </>
            )}

            {/* Subtle Data Markers */}
            {coords.map((pt, idx) => {
              const isLoss = pt.netLkr < 0;
              const isHovered = hoveredIdx === idx;
              if (!isHovered && !isLoss && selectedMonth === "All") return null;
              return (
                <circle
                  key={pt.date}
                  cx={pt.x}
                  cy={pt.y}
                  r={isHovered ? 6.5 : isLoss ? 4 : 3.5}
                  fill={isLoss ? "#DC2626" : "#2E6347"}
                  stroke="#FFFFFF"
                  strokeWidth={2}
                />
              );
            })}

            {/* Hover Crosshair Guide */}
            {activePoint && (
              <line
                x1={activePoint.x}
                y1={padTop}
                x2={activePoint.x}
                y2={padTop + plotH}
                stroke="#94A3B8"
                strokeWidth={1}
                strokeDasharray="4 4"
              />
            )}
          </svg>

          {/* Crisp Floating HTML Tooltip */}
          {activePoint && (
            <div
              style={{
                left: `${tooltipLeftPct}%`,
                top: `${Math.max(8, Math.min(68, tooltipTopPct - 12))}%`,
              }}
              className={cn(
                "pointer-events-none absolute z-10 w-52 rounded-xl bg-forest-900 text-white px-3.5 py-2.5 shadow-lg border border-white/10 transition-all duration-75",
                flipLeft ? "-translate-x-[calc(100%+14px)]" : "translate-x-3.5"
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold">{activePoint.dateLabel}</span>
                <span
                  className={cn(
                    "text-[10px] font-semibold px-1.5 py-0.5 rounded",
                    activePoint.netLkr < 0
                      ? "bg-red-500/20 text-red-200"
                      : "bg-emerald-500/20 text-emerald-200"
                  )}
                >
                  {activePoint.netLkr < 0 ? "Loss" : "Profit"}
                </span>
              </div>

              <div
                className={cn(
                  "text-base font-bold tabular-nums mt-1",
                  activePoint.netLkr < 0 ? "text-red-300" : "text-emerald-300"
                )}
              >
                {formatLKR(activePoint.netLkr)}
              </div>

              <div className="mt-1.5 pt-1.5 border-t border-white/10 flex justify-between text-[11px] text-[#C5D6CC] tabular-nums">
                <span>Rev {formatLKR(activePoint.revenueLkr)}</span>
                <span>Cost {formatLKR(activePoint.costsLkr)}</span>
              </div>
            </div>
          )}
        </div>

        {/* Clean Footer Legend + Summary */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-border text-xs">
          <div className="flex flex-wrap items-center gap-5 text-ink-secondary">
            <span className="inline-flex items-center gap-2">
              <span className="w-3 h-0.5 bg-primary inline-block rounded-full" />
              <span>Profit (above Rs. 0)</span>
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="w-3 h-0.5 bg-red-600 inline-block rounded-full" />
              <span>Loss (below Rs. 0)</span>
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="w-3 border-t border-dashed border-red-600 inline-block" />
              <span>Break-even (Rs. 0)</span>
            </span>
          </div>

          <div className="flex items-center gap-4 tabular-nums">
            <span className="text-ink-muted">
              <strong className="text-primary">{stats.profitDays}</strong> profit ·{" "}
              <strong className="text-red-600">{stats.lossDays}</strong> loss
            </span>
            <span
              className={cn(
                "font-bold",
                stats.periodNet < 0 ? "text-red-600" : "text-ink"
              )}
            >
              Period net: {formatLKR(stats.periodNet)}
            </span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
