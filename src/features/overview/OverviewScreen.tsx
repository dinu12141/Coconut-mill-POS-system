import { ArrowRight, Lock } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { StatCard } from "@/components/ui/StatCard";
import { hasPermission } from "@/lib/rbac";
import { formatLiters, formatLKR, formatWeightKg } from "@/lib/utils";
import { useMillStore } from "@/store/millStore";
import type {
  DailySalesPoint,
  InventoryOverviewRow,
  KpiMetric,
  NavRouteId,
} from "@/types/system";
import { InventoryOverviewCard } from "./InventoryOverviewCard";
import { WeeklySalesChart } from "./WeeklySalesChart";

interface OverviewScreenProps {
  onNavigate: (route: NavRouteId) => void;
}

export function OverviewScreen({ onNavigate }: OverviewScreenProps) {
  const {
    state,
    totalOilStockL,
    totalRawMaterialsKg,
    todaySalesLkr,
    todayBottlesSold,
    monthlyPnl,
  } = useMillStore();

  const kpis: KpiMetric[] = [
    {
      id: "today-sales",
      label: "Today's sales",
      value: formatLKR(todaySalesLkr),
      subtext: `${todayBottlesSold} oil bottles + raw sales`,
    },
    {
      id: "oil-stock",
      label: "Bulk oil stock",
      value: formatLiters(totalOilStockL),
      subtext: "Available in mill tank",
    },
    {
      id: "raw-materials",
      label: "Raw materials",
      value: formatWeightKg(totalRawMaterialsKg),
      subtext: "In mill store",
    },
    {
      id: "monthly-profit",
      label: "Monthly profit",
      value: formatLKR(monthlyPnl.netProfit),
      subtext: "Net operating profit",
    },
  ];

  const weeklyChartData: DailySalesPoint[] = [
    ...state.weeklySalesBaseline,
    {
      day: "Tue",
      salesLkr: todaySalesLkr,
      bottles: todayBottlesSold,
      isCurrent: true,
    },
  ];

  const inventoryRows: InventoryOverviewRow[] = [
    ...state.rawMaterials.map((m) => ({
      id: m.id,
      name: m.name,
      quantity: `${m.stockKg} kg`,
      category: "raw" as const,
    })),
    {
      id: "bulk-oil",
      name: "Bulk oil tank",
      quantity: `${Number(state.bulkOilL.toFixed(2))} L`,
      category: "oil" as const,
    },
  ];

  const lowRawMaterials = state.rawMaterials.filter(
    (m) => m.stockKg <= m.lowStockThresholdKg
  );
  const lowBulkOil = state.bulkOilL <= 25;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div>
        <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-ink leading-tight">
          Business overview
        </h1>
        <p className="text-xs sm:text-sm text-ink-secondary mt-1">
          Monitor your mill&apos;s daily performance.
        </p>
      </div>

      {/* 4 KPI Summary Cards */}
      <section
        aria-label="Daily performance metrics"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
      >
        {kpis.map((metric) =>
          metric.id === "monthly-profit" &&
          !hasPermission(state.role, "view:financial-kpis") ? (
            <Card
              key={metric.id}
              className="p-5 flex flex-col justify-between gap-2 bg-surface-muted"
            >
              <span className="text-[13px] font-medium text-ink-secondary flex items-center justify-between">
                {metric.label}
                <Lock className="w-3.5 h-3.5 text-ink-muted" />
              </span>
              <div className="text-lg font-semibold text-ink-muted">
                Restricted ({state.role})
              </div>
              <span className="text-xs text-ink-muted">
                Admin or Manager sign-in required for P&amp;L
              </span>
            </Card>
          ) : (
            <StatCard key={metric.id} metric={metric} />
          )
        )}
      </section>

      {/* Weekly Sales Performance & Inventory Overview */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 xl:col-span-8">
          <WeeklySalesChart data={weeklyChartData} />
        </div>
        <div className="lg:col-span-5 xl:col-span-4">
          <InventoryOverviewCard rows={inventoryRows} />
        </div>
      </section>

      {/* Today's Priorities Banner */}
      <section
        aria-label="Today's priorities"
        className="rounded-xl bg-primary-soft border border-primary-border px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
      >
        <div>
          <h2 className="text-sm font-semibold text-forest-900">
            Today&apos;s priorities
          </h2>
          <p className="text-[13.5px] text-forest-800 mt-0.5">
            {lowBulkOil
              ? `Bulk oil tank is low (${state.bulkOilL.toFixed(2)} L) — update bulk stock before busy counter hours.`
              : lowRawMaterials.length > 0
                ? `Low raw stock on ${lowRawMaterials.map((m) => m.name).join(", ")} — review purchasing and cash register.`
                : "Monitor bulk oil levels, coconut stock, and reconcile the cash register."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate("sales-pos")}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-forest-900 hover:text-primary transition-colors cursor-pointer"
          >
            <span>Sales POS</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <span className="text-primary-border">|</span>
          <button
            type="button"
            onClick={() => onNavigate("oil-stock")}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-forest-900 hover:text-primary transition-colors cursor-pointer"
          >
            <span>Oil stock</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <span className="text-primary-border">|</span>
          <button
            type="button"
            onClick={() => onNavigate("cash-register")}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-forest-900 hover:text-primary transition-colors cursor-pointer"
          >
            <span>Cash register</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </section>
    </div>
  );
}
