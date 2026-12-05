import { useMemo } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { calculateTodayMetrics } from "@/lib/accounting";
import { cn, formatLKR } from "@/lib/utils";
import { sanitizeCsvCell } from "@/lib/validation";
import { useMillStore } from "@/store/millStore";
import { ProfitLossChart, type DailyPnlPoint } from "./ProfitLossChart";

function buildHistoricalDailyPoints(
  decLiveRev: number,
  decLiveCosts: number,
  decLiveNet: number
): DailyPnlPoint[] {
  const months: Array<{
    key: string;
    num: string;
    points: Array<{ day: number; rev: number; cost: number }>;
  }> = [
    {
      key: "Jul",
      num: "07",
      points: [
        { day: 5, rev: 24500, cost: 19200 },
        { day: 12, rev: 28200, cost: 21400 },
        { day: 19, rev: 19000, cost: 22400 }, // Mid-July dip (Loss)
        { day: 26, rev: 29800, cost: 22600 },
      ],
    },
    {
      key: "Aug",
      num: "08",
      points: [
        { day: 4, rev: 27400, cost: 21000 },
        { day: 11, rev: 30500, cost: 22100 },
        { day: 18, rev: 26800, cost: 20900 },
        { day: 25, rev: 32000, cost: 23200 },
      ],
    },
    {
      key: "Sep",
      num: "09",
      points: [
        { day: 5, rev: 21500, cost: 23000 }, // Loss
        { day: 12, rev: 17800, cost: 24200 }, // Loss
        { day: 19, rev: 20400, cost: 22800 }, // Loss
        { day: 26, rev: 25600, cost: 22400 },
      ],
    },
    {
      key: "Oct",
      num: "10",
      points: [
        { day: 5, rev: 29400, cost: 22000 },
        { day: 12, rev: 33200, cost: 24100 },
        { day: 19, rev: 22400, cost: 24600 }, // Slight loss
        { day: 26, rev: 34500, cost: 25100 },
      ],
    },
    {
      key: "Nov",
      num: "11",
      points: [
        { day: 4, rev: 31200, cost: 23500 },
        { day: 11, rev: 33800, cost: 24200 },
        { day: 18, rev: 35600, cost: 25000 },
        { day: 25, rev: 37400, cost: 26100 },
      ],
    },
  ];

  const points: DailyPnlPoint[] = [];

  for (const m of months) {
    for (const pt of m.points) {
      const dd = String(pt.day).padStart(2, "0");
      points.push({
        date: `2026-${m.num}-${dd}`,
        dateLabel: `${m.key} ${dd}, 2026`,
        monthKey: m.key,
        revenueLkr: pt.rev,
        costsLkr: pt.cost,
        netLkr: pt.rev - pt.cost,
      });
    }
  }

  // December (current month) ending with live store calculation on Dec 02
  points.push({
    date: "2026-12-01",
    dateLabel: "Dec 01, 2026",
    monthKey: "Dec",
    revenueLkr: 34200,
    costsLkr: 27400,
    netLkr: 6800,
  });
  points.push({
    date: "2026-12-02",
    dateLabel: "Dec 02, 2026 (Live)",
    monthKey: "Dec",
    revenueLkr: decLiveRev,
    costsLkr: decLiveCosts,
    netLkr: decLiveNet,
    isCurrent: true,
  });

  return points;
}

export function ProfitLossScreen() {
  const { state, monthlyPnl, todaySalesLkr } = useMillStore();

  const isLoss = monthlyPnl.netProfit < 0;
  const total = Math.max(monthlyPnl.salesRevenue, 1);
  const cogsPct = Math.min(100, Math.round((monthlyPnl.cogs / total) * 100));
  const expPct = Math.min(
    100 - cogsPct,
    Math.round((monthlyPnl.operatingExpenses / total) * 100)
  );
  const salPct = Math.min(
    100 - cogsPct - expPct,
    Math.round((monthlyPnl.employeeSalaries / total) * 100)
  );
  const netPct = Math.max(0, 100 - cogsPct - expPct - salPct);

  const d = new Date();
  const todayStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const todayStats = calculateTodayMetrics(state, todayStr);
  const todayLiveCosts = todayStats.todayCostsLkr;
  const todayLiveNet = todayStats.todayNetLkr;

  const dailyTrend = useMemo(
    () =>
      buildHistoricalDailyPoints(
        todaySalesLkr,
        todayLiveCosts,
        todayLiveNet
      ),
    [todaySalesLkr, todayLiveCosts, todayLiveNet]
  );

  const activePurchaseBills = state.purchaseBills.filter(
    (p) => p.status !== "Cancelled"
  );
  const totalCoconutPurchasesLkr = activePurchaseBills.reduce(
    (s, p) => s + p.totalAmountLkr,
    0
  );
  const totalCoconutPurchasesKg = Number(
    activePurchaseBills.reduce((s, p) => s + p.netWeightKg, 0).toFixed(2)
  );

  const handleExportPnlCsv = () => {
    const rows = [
      ["Line Item", "Amount (LKR)"],
      ["Oil bottle sales revenue", String(monthlyPnl.oilSalesRevenue)],
      ["Raw material sales revenue", String(monthlyPnl.rawMaterialSalesRevenue)],
      ["Total sales revenue", String(monthlyPnl.salesRevenue)],
      ["Cost of goods sold (COGS)", String(-monthlyPnl.cogs)],
      ["Gross profit", String(monthlyPnl.grossProfit)],
      ["Operating expenses", String(-monthlyPnl.operatingExpenses)],
      ["Employee salaries", String(-monthlyPnl.employeeSalaries)],
      ["Net profit / loss", String(monthlyPnl.netProfit)],
      ["Margin (%)", String(monthlyPnl.marginPercent)],
      ["Coconut purchases (Inventory asset - excluded from P&L)", String(totalCoconutPurchasesLkr)],
    ];
    const csv = rows
      .map((r) => r.map((c) => sanitizeCsvCell(c)).join(","))
      .join("\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "ceylon-oil-mill-monthly-pnl.csv";
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-ink leading-tight">
            Monthly profit &amp; loss
          </h1>
          <p className="text-xs sm:text-sm text-ink-secondary mt-1">
            Calculated using Cost of Goods Sold (COGS) for oil actually sold — not raw coconut purchases.
          </p>
        </div>

        <Button variant="outline" size="md" onClick={handleExportPnlCsv}>
          <Download className="w-4 h-4" />
          <span>Export P&amp;L CSV</span>
        </Button>
      </div>

      {/* Main P&L Card matching Figure 06 */}
      <Card className="p-4 sm:p-6 space-y-5 sm:space-y-6">
        <div>
          <div className="text-xs font-medium text-ink-muted">
            Monthly profit &amp; loss · Live calculation
          </div>
          <div
            className={cn(
              "text-3xl sm:text-4xl font-bold tabular-nums mt-1",
              isLoss ? "text-red-600" : "text-ink"
            )}
          >
            {formatLKR(monthlyPnl.netProfit)}
          </div>
          <div
            className={cn(
              "text-xs mt-1 tabular-nums",
              isLoss ? "text-red-600 font-semibold" : "text-ink-secondary"
            )}
          >
            {isLoss ? "Net operating loss" : "Net operating profit"} ·{" "}
            {monthlyPnl.marginPercent}% margin
          </div>
        </div>

        {/* Proportional Stacked Breakdown Bar */}
        <div className="space-y-2">
          <div className="h-3.5 w-full rounded-md overflow-hidden flex bg-surface-muted border border-border">
            <div
              style={{ width: `${cogsPct}%` }}
              className="bg-[#7D8C82]"
              title={`COGS (${cogsPct}%)`}
            />
            <div
              style={{ width: `${expPct}%` }}
              className="bg-gold"
              title={`Operating expenses (${expPct}%)`}
            />
            <div
              style={{ width: `${salPct}%` }}
              className="bg-primary"
              title={`Employee salaries (${salPct}%)`}
            />
            {isLoss ? (
              <div
                style={{ width: `${Math.max(6, 100 - cogsPct - expPct - salPct)}%` }}
                className="bg-red-600"
                title="Net loss"
              />
            ) : (
              <div
                style={{ width: `${netPct}%` }}
                className="bg-forest-900"
                title={`Net profit (${netPct}%)`}
              />
            )}
          </div>

          <div className="flex flex-wrap gap-4 text-[11px] text-ink-secondary">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#7D8C82]" />
              COGS ({cogsPct}%)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-gold" />
              Operating expenses ({expPct}%)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-primary" />
              Salaries ({salPct}%)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className={cn(
                  "w-2.5 h-2.5 rounded-xs",
                  isLoss ? "bg-red-600" : "bg-forest-900"
                )}
              />
              {isLoss ? "Net loss" : `Net profit (${netPct}%)`}
            </span>
          </div>
        </div>

        {/* P&L Statement Rows */}
        <div className="divide-y divide-border text-sm">
          <div className="py-3.5 flex items-center justify-between">
            <div>
              <span className="text-ink-secondary">Sales revenue (Oil + Raw materials)</span>
              {monthlyPnl.rawMaterialSalesRevenue > 0 && (
                <div className="text-[11px] text-ink-muted tabular-nums">
                  Oil: {formatLKR(monthlyPnl.oilSalesRevenue)} · Raw materials: {formatLKR(monthlyPnl.rawMaterialSalesRevenue)}
                </div>
              )}
            </div>
            <span className="font-bold text-ink tabular-nums">
              {formatLKR(monthlyPnl.salesRevenue)}
            </span>
          </div>
          <div className="py-3.5 flex items-center justify-between">
            <span className="text-ink-secondary">Cost of goods sold</span>
            <span className="font-semibold text-ink tabular-nums">
              − {formatLKR(monthlyPnl.cogs)}
            </span>
          </div>
          <div className="py-3.5 flex items-center justify-between bg-surface-muted/50 px-3 -mx-3 rounded-lg">
            <span className="font-semibold text-ink">Gross profit</span>
            <span className="font-bold text-ink tabular-nums">
              {formatLKR(monthlyPnl.grossProfit)}
            </span>
          </div>
          <div className="py-3.5 flex items-center justify-between">
            <span className="text-ink-secondary">Operating expenses</span>
            <span className="font-semibold text-ink tabular-nums">
              − {formatLKR(monthlyPnl.operatingExpenses)}
            </span>
          </div>
          <div className="py-3.5 flex items-center justify-between">
            <span className="text-ink-secondary">Employee salaries</span>
            <span className="font-semibold text-ink tabular-nums">
              − {formatLKR(monthlyPnl.employeeSalaries)}
            </span>
          </div>
          <div className="py-4 flex items-center justify-between border-t-2 border-forest-900/20">
            <span className="text-base font-bold text-ink">
              {isLoss ? "Net loss" : "Net profit"}
            </span>
            <span
              className={cn(
                "text-xl font-bold tabular-nums",
                isLoss ? "text-red-600" : "text-forest-900"
              )}
            >
              {formatLKR(monthlyPnl.netProfit)}
            </span>
          </div>
        </div>
      </Card>

      {/* Daily Profit & Loss Analyzer Graph */}
      <ProfitLossChart points={dailyTrend} />

      <Card>
        <CardHeader>
          <CardTitle>Accounting rule — COGS vs raw coconut purchases</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-xs text-ink-secondary leading-relaxed">
          <p>
            Total coconut purchases are added to Raw Material Inventory (balance sheet) rather than deducted all at once from P&amp;L. Only the production COGS corresponding to sold oil bottles is deducted in Monthly P&amp;L, while Cash Register tracks actual cash inflows and outflows separately.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="rounded-xl bg-surface-muted border border-border px-4 py-3 flex items-center justify-between">
              <span>Coconut purchases (Inventory asset, not P&amp;L expense)</span>
              <strong className="text-ink tabular-nums">
                {formatLKR(totalCoconutPurchasesLkr)} ({totalCoconutPurchasesKg} kg)
              </strong>
            </div>
            <div className="rounded-xl bg-primary-soft border border-primary-border px-4 py-3 flex items-center justify-between">
              <span className="text-forest-900">COGS of oil sold (Deducted in P&amp;L)</span>
              <strong className="text-forest-900 tabular-nums">
                {formatLKR(monthlyPnl.cogs)}
              </strong>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
