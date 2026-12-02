import { cn } from "@/lib/utils";
import type { KpiMetric } from "@/types/system";
import { Card } from "./Card";

interface StatCardProps {
  metric: KpiMetric;
  className?: string;
}

export function StatCard({ metric, className }: StatCardProps) {
  return (
    <Card className={cn("p-5 flex flex-col justify-between gap-2", className)}>
      <span className="text-[13px] font-medium text-ink-secondary">
        {metric.label}
      </span>
      <div
        className={cn(
          "text-[26px] leading-tight font-bold tracking-tight tabular-nums",
          metric.accent === "gold" ? "text-gold" : "text-ink"
        )}
      >
        {metric.value}
      </div>
      <span className="text-xs text-ink-muted">{metric.subtext}</span>
    </Card>
  );
}
