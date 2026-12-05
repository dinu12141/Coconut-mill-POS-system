import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { cn, formatLKR } from "@/lib/utils";
import type { DailySalesPoint } from "@/types/system";

interface WeeklySalesChartProps {
  data: DailySalesPoint[];
}

export function WeeklySalesChart({ data }: WeeklySalesChartProps) {
  const [hoveredDay, setHoveredDay] = useState<string | null>(null);

  const maxSales = Math.max(...data.map((d) => d.salesLkr), 1);
  const activePoint =
    data.find((d) => d.day === hoveredDay) ??
    data.find((d) => d.isCurrent) ??
    data[data.length - 1];

  return (
    <Card className="flex flex-col justify-between h-full">
      <CardHeader className="flex flex-wrap flex-row items-start justify-between gap-2 sm:gap-4">
        <div>
          <CardTitle>Weekly sales performance</CardTitle>
        </div>
        {activePoint && (
          <div className="text-right">
            <div className="text-xs font-medium text-ink-muted">
              {activePoint.day} {activePoint.isCurrent ? "(Today)" : ""}
            </div>
            <div className="text-sm font-semibold text-ink tabular-nums">
              {formatLKR(activePoint.salesLkr)}{" "}
              <span className="text-xs font-normal text-ink-muted">
                · {activePoint.bottles} bottles
              </span>
            </div>
          </div>
        )}
      </CardHeader>

      <CardContent className="pt-2">
        {/* Chart area */}
        <div className="h-[200px] sm:h-[220px] flex items-end justify-between gap-1.5 sm:gap-4 pt-6 pb-1 px-1 sm:px-2 border-b border-border/70">
          {data.map((point) => {
            const heightPct = Math.max(
              14,
              Math.round((point.salesLkr / maxSales) * 100)
            );
            const isHovered = hoveredDay === point.day;

            return (
              <button
                key={point.day}
                type="button"
                onMouseEnter={() => setHoveredDay(point.day)}
                onMouseLeave={() => setHoveredDay(null)}
                onFocus={() => setHoveredDay(point.day)}
                onBlur={() => setHoveredDay(null)}
                className="group flex-1 h-full flex flex-col justify-end items-center focus:outline-none cursor-pointer"
                aria-label={`${point.day}: ${formatLKR(point.salesLkr)}, ${point.bottles} bottles`}
              >
                <div
                  style={{ height: `${heightPct}%` }}
                  className={cn(
                    "w-full max-w-[44px] rounded-t-md transition-all duration-200",
                    point.isCurrent
                      ? "bg-gold group-hover:bg-gold-hover"
                      : "bg-primary group-hover:bg-primary-hover",
                    isHovered && "ring-2 ring-offset-2 ring-primary/30"
                  )}
                />
              </button>
            );
          })}
        </div>

        {/* X-axis day labels */}
        <div className="flex items-center justify-between gap-1.5 sm:gap-4 px-1 sm:px-2 pt-2.5">
          {data.map((point) => (
            <div
              key={point.day}
              className={cn(
                "flex-1 text-center text-xs font-medium",
                point.isCurrent ? "text-gold font-semibold" : "text-ink-muted"
              )}
            >
              {point.day}
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
