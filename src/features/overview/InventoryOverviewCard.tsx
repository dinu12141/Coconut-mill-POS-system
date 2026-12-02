import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import type { InventoryOverviewRow } from "@/types/system";

interface InventoryOverviewCardProps {
  rows: InventoryOverviewRow[];
}

export function InventoryOverviewCard({ rows }: InventoryOverviewCardProps) {
  return (
    <Card className="h-full flex flex-col">
      <CardHeader className="pb-2">
        <CardTitle>Inventory overview</CardTitle>
      </CardHeader>

      <CardContent className="flex-1 flex flex-col justify-between pt-1">
        <ul className="divide-y divide-border/80">
          {rows.map((row) => (
            <li
              key={row.id}
              className="py-3.5 first:pt-2 last:pb-1 flex items-center justify-between text-sm"
            >
              <span className="text-ink-secondary">{row.name}</span>
              <span className="font-semibold text-ink tabular-nums">
                {row.quantity}
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
