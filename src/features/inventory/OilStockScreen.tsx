import { useEffect, useMemo, useState } from "react";
import { ArrowRight, SlidersHorizontal } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { litersToMl } from "@/lib/accounting";
import { hasPermission } from "@/lib/rbac";
import { cn, formatLiters, formatLKR } from "@/lib/utils";
import { useMillStore } from "@/store/millStore";
import type { NavRouteId, StockMovementType } from "@/types/system";
import { StockAdjustmentModal } from "./StockAdjustmentModal";

const MOVEMENT_BADGES: Record<
  StockMovementType,
  { label: string; variant: "primary" | "gold" | "danger" | "neutral" }
> = {
  bottling_transfer: { label: "Transfer", variant: "neutral" },
  finished_goods_sale: { label: "Bottle sale", variant: "danger" },
  production_output: { label: "Bulk added", variant: "primary" },
  stock_adjustment: { label: "Bulk update", variant: "gold" },
  sale_return: { label: "Sale return", variant: "primary" },
  sale_cancellation: { label: "Sale voided", variant: "gold" },
};

interface OilStockScreenProps {
  onNavigate: (route: NavRouteId) => void;
  initialShowAdjustment?: boolean;
}

export function OilStockScreen({
  onNavigate,
  initialShowAdjustment = false,
}: OilStockScreenProps) {
  const { state } = useMillStore();
  const [adjustOpen, setAdjustOpen] = useState(initialShowAdjustment);

  useEffect(() => {
    setAdjustOpen(initialShowAdjustment);
  }, [initialShowAdjustment]);

  const bulkMl = litersToMl(state.bulkOilL);

  const ledgerWithBalances = useMemo(() => {
    let runBulk = state.bulkOilL;
    return state.stockLedger.map((entry) => {
      const bulkAfter = Number(runBulk.toFixed(2));
      runBulk = Number((runBulk - entry.bulkDeltaL).toFixed(2));
      return {
        ...entry,
        bulkAfter,
      };
    });
  }, [state.stockLedger, state.bulkOilL]);

  const tankCapacity = Math.max(120, state.bulkOilL * 1.25);
  const fillRatio = Math.min(0.85, Math.max(0.18, state.bulkOilL / tankCapacity));
  const liquidHeight = Math.round(76 * fillRatio);
  const liquidY = 92 - liquidHeight;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-ink leading-tight">
            Bulk oil stock
          </h1>
          <p className="text-xs sm:text-sm text-ink-secondary mt-1">
            Update oil stock as bulk liters; Sales POS bottle billing deducts liters automatically from this tank.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
          {hasPermission(state.role, "stock:adjust-oil") && (
            <Button
              variant="primary"
              size="md"
              onClick={() => setAdjustOpen(true)}
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span>Update / adjust bulk oil</span>
            </Button>
          )}
          <Button
            variant="outline"
            size="md"
            onClick={() => onNavigate("sales-pos")}
          >
            <span>Open Sales POS</span>
            <ArrowRight className="w-4 h-4" />
          </Button>
        </div>
      </div>

      {/* Bulk Oil Tank Overview */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
        <Card className="md:col-span-7 p-4 sm:p-6 flex flex-col sm:flex-row items-center gap-4 sm:gap-6 text-center sm:text-left">
          <svg
            viewBox="0 0 110 106"
            className="w-24 h-24 shrink-0"
            role="img"
            aria-label={`Bulk oil tank ${Number(state.bulkOilL.toFixed(1))} liters`}
          >
            <defs>
              <clipPath id="bulk-tank-clip">
                <rect x="10" y="14" width="90" height="82" rx="14" />
              </clipPath>
            </defs>
            <rect
              x="10"
              y="14"
              width="90"
              height="82"
              rx="14"
              fill="#F5EBD6"
              stroke="#B89B67"
              strokeWidth="2"
            />
            <g clipPath="url(#bulk-tank-clip)">
              <rect
                x="10"
                y={liquidY}
                width="90"
                height={liquidHeight + 8}
                fill="#D49E42"
              />
              <ellipse
                cx="55"
                cy={liquidY}
                rx="45"
                ry="5"
                fill="#E0AF57"
              />
            </g>
            <ellipse
              cx="55"
              cy="18"
              rx="45"
              ry="7"
              fill="#EFE2C7"
              stroke="#B89B67"
              strokeWidth="1.5"
            />
            <rect
              x="10"
              y="14"
              width="90"
              height="82"
              rx="14"
              fill="none"
              stroke="#B89B67"
              strokeWidth="2"
            />
            <text
              x="55"
              y={Math.min(82, Math.max(58, liquidY + liquidHeight / 2 + 6))}
              textAnchor="middle"
              fontSize="16"
              fontWeight="700"
              fill="#17261E"
            >
              {Number(state.bulkOilL.toFixed(1))} L
            </text>
          </svg>

          <div className="space-y-1">
            <div className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Available Bulk Oil Tank
            </div>
            <div className="text-3xl font-bold text-ink tabular-nums">
              {formatLiters(state.bulkOilL)}
            </div>
            <div className="text-xs text-ink-secondary leading-relaxed">
              Every bottle sold at Sales POS deducts its liter volume directly from this balance.
            </div>
          </div>
        </Card>

        <Card className="md:col-span-5 p-6 flex flex-col justify-center gap-2">
          <div className="text-xs font-medium text-ink-secondary">
            Estimated bulk cost basis
          </div>
          <div className="text-2xl font-bold text-forest-900 tabular-nums">
            {formatLKR(state.bulkOilCostPerLiterLkr)} / L
          </div>
          <div className="text-xs text-ink-muted">
            Tank valuation: {formatLKR(Math.round(state.bulkOilL * state.bulkOilCostPerLiterLkr))}
          </div>
        </Card>
      </div>

      {/* Bottle Equivalent Fill Capacity */}
      <Card>
        <CardHeader>
          <CardTitle>Sellable bottle capacity from current bulk tank</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {state.products.map((p) => {
              const unitMl = Math.max(1, litersToMl(p.litersPerBottle));
              const canFillCount = Math.floor(bulkMl / unitMl);
              const isLow = canFillCount <= 3;
              return (
                <div
                  key={p.id}
                  className="rounded-xl border border-border bg-surface-muted/40 p-3.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-ink">
                      {p.sizeLabel}
                    </span>
                    {isLow && <Badge variant="gold">Low</Badge>}
                  </div>
                  <div className="text-xl font-bold text-ink tabular-nums">
                    {canFillCount}{" "}
                    <span className="text-xs font-normal text-ink-muted">
                      btls
                    </span>
                  </div>
                  <div className="text-xs text-ink-muted tabular-nums">
                    {formatLiters(p.litersPerBottle)} / bottle
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Bulk Oil Stock Ledger */}
      <Card>
        <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-2">
          <div>
            <CardTitle>Bulk oil stock ledger</CardTitle>
            <p className="text-xs text-ink-muted mt-0.5">
              Tracks bulk additions, corrections, POS bottle deductions, and sale returns/cancellations.
            </p>
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto border border-border rounded-xl">
            <table className="w-full text-xs">
              <thead className="bg-forest-900 text-white">
                <tr>
                  <th className="text-left px-3.5 py-2.5 font-semibold">Time</th>
                  <th className="text-left px-3.5 py-2.5 font-semibold">Type</th>
                  <th className="text-left px-3.5 py-2.5 font-semibold">Movement</th>
                  <th className="text-right px-3.5 py-2.5 font-semibold">Delta (L)</th>
                  <th className="text-right px-3.5 py-2.5 font-semibold">Balance (L)</th>
                  <th className="text-left px-3.5 py-2.5 font-semibold">Reason</th>
                  <th className="text-left px-3.5 py-2.5 font-semibold">User</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {ledgerWithBalances.map((entry, idx) => {
                  const badgeMeta = MOVEMENT_BADGES[entry.type];
                  const deltaVal = entry.bulkDeltaL;
                  return (
                    <tr
                      key={entry.id}
                      className={cn(
                        idx % 2 === 1 ? "bg-surface-muted/40" : "bg-surface"
                      )}
                    >
                      <td className="px-3.5 py-2.5 text-ink-muted tabular-nums whitespace-nowrap">
                        {entry.timestamp}
                      </td>
                      <td className="px-3.5 py-2.5 whitespace-nowrap">
                        <Badge variant={badgeMeta.variant}>
                          {badgeMeta.label}
                        </Badge>
                      </td>
                      <td className="px-3.5 py-2.5 font-medium text-ink">
                        {entry.description}
                      </td>
                      <td
                        className={cn(
                          "px-3.5 py-2.5 text-right tabular-nums font-semibold",
                          deltaVal > 0
                            ? "text-primary"
                            : deltaVal < 0
                              ? "text-red-700"
                              : "text-ink-muted"
                        )}
                      >
                        {deltaVal > 0 ? "+" : ""}
                        {deltaVal.toFixed(2)} L
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums font-bold text-forest-900">
                        {entry.bulkAfter.toFixed(2)} L
                      </td>
                      <td className="px-3.5 py-2.5 text-ink-secondary">
                        {entry.reason}
                      </td>
                      <td className="px-3.5 py-2.5 text-ink-secondary whitespace-nowrap">
                        {entry.user}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <StockAdjustmentModal
        open={adjustOpen}
        onClose={() => setAdjustOpen(false)}
      />
    </div>
  );
}
