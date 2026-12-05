import { useEffect, useMemo, useState } from "react";
import { Download, FileSpreadsheet, Printer } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import {
  calculateSalesPeriodSummary,
  litersToMl,
  roundCurrencyLkr,
} from "@/lib/accounting";
import { cn, formatLiters, formatLKR } from "@/lib/utils";
import { sanitizeCsvCell } from "@/lib/validation";
import { useMillStore } from "@/store/millStore";

type ReportTab =
  | "sales"
  | "raw-sales"
  | "purchases"
  | "stock"
  | "expenses"
  | "payroll"
  | "cash"
  | "audit";

type SalesPeriod = "daily" | "weekly" | "monthly";

export function ReportsScreen() {
  const { state, cashBalanceLkr } = useMillStore();
  const [tab, setTab] = useState<ReportTab>("sales");
  const [salesPeriod, setSalesPeriod] = useState<SalesPeriod>("daily");
  const [countedCashInput, setCountedCashInput] = useState(
    String(cashBalanceLkr)
  );
  const [countedEdited, setCountedEdited] = useState(false);

  useEffect(() => {
    if (!countedEdited) {
      setCountedCashInput(String(cashBalanceLkr));
    }
  }, [cashBalanceLkr, countedEdited]);

  // Sold bottle quantities & liters breakdown across active sales bills (minus returns)
  const bottleSalesBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { sizeLabel: string; soldQty: number; liters: number; revenueLkr: number }
    >();
    for (const bill of state.salesBills) {
      if (bill.status === "Cancelled") continue;
      const subtotal =
        bill.subtotalLkr ?? bill.totalAmountLkr + (bill.discountLkr ?? 0);
      const netRatio = subtotal > 0 ? bill.totalAmountLkr / subtotal : 1;
      for (const item of bill.items) {
        const netQty = Math.max(0, item.qty - item.returnedQty);
        const prev = map.get(item.productId) ?? {
          sizeLabel: item.sizeLabel,
          soldQty: 0,
          liters: 0,
          revenueLkr: 0,
        };
        const itemMl = netQty * litersToMl(item.litersPerBottle);
        const itemNetRev = roundCurrencyLkr(netQty * item.unitPriceLkr * netRatio);
        map.set(item.productId, {
          sizeLabel: item.sizeLabel,
          soldQty: prev.soldQty + netQty,
          liters: Number(((litersToMl(prev.liters) + itemMl) / 1000).toFixed(2)),
          revenueLkr: prev.revenueLkr + itemNetRev,
        });
      }
    }
    return Array.from(map.values());
  }, [state.salesBills]);

  // Daily / Weekly / Monthly net summary metrics excluding cancelled bills and returns
  const periodSummary = useMemo(() => {
    const d = new Date();
    const todayPrefix = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    return calculateSalesPeriodSummary(state, salesPeriod, todayPrefix);
  }, [salesPeriod, state]);

  const cashSummary = useMemo(() => {
    const openingFloat = state.cashEntries
      .filter((c) => c.source === "Opening Float")
      .reduce((s, c) => s + c.amountLkr, 0);
    const inflows = state.cashEntries
      .filter((c) => c.type === "inflow")
      .reduce((s, c) => s + c.amountLkr, 0);
    const outflows = state.cashEntries
      .filter((c) => c.type === "outflow")
      .reduce((s, c) => s + c.amountLkr, 0);
    const counted = Number(countedCashInput) || 0;
    return {
      openingFloat,
      inflows,
      outflows,
      expected: cashBalanceLkr,
      counted,
      variance: counted - cashBalanceLkr,
    };
  }, [state.cashEntries, cashBalanceLkr, countedCashInput]);

  const downloadCsv = (filename: string, headers: string[], rows: string[][]) => {
    const csvLines = [
      headers.map((h) => sanitizeCsvCell(h)).join(","),
      ...rows.map((r) => r.map((cell) => sanitizeCsvCell(cell)).join(",")),
    ];
    // UTF-8 BOM ensures Excel renders Sinhala and LKR cleanly
    const blob = new Blob(["\uFEFF" + csvLines.join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handlePrintPdf = () => {
    document.body.classList.add("printing-report");
    const cleanup = () => {
      document.body.classList.remove("printing-report");
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup);
    window.print();
    setTimeout(cleanup, 1200);
  };

  const handleExport = () => {
    if (tab === "sales") {
      downloadCsv(
        `ceylon-oil-mill-sales-${salesPeriod}.csv`,
        ["Bill No", "Date", "Customer", "Bottles", "Liters", "Subtotal LKR", "Discount LKR", "Total LKR", "COGS LKR", "Payment", "Status"],
        state.salesBills.map((b) => [
          b.billNumber,
          b.createdAt,
          b.customerLabel,
          String(b.totalBottles),
          String(b.totalLiters),
          String(b.subtotalLkr ?? b.totalAmountLkr + (b.discountLkr ?? 0)),
          String(b.discountLkr ?? 0),
          String(b.totalAmountLkr),
          String(b.totalCogsLkr),
          b.paymentMethod,
          b.status,
        ])
      );
    } else if (tab === "purchases") {
      downloadCsv(
        "ceylon-oil-mill-purchases.csv",
        ["Bill No", "Date", "Supplier", "Material", "Net KG", "Rate LKR", "Total LKR", "Method", "Status"],
        state.purchaseBills.map((p) => [
          p.billNumber,
          p.createdAt,
          p.supplierName,
          p.materialName,
          String(p.netWeightKg),
          String(p.ratePerKg),
          String(p.totalAmountLkr),
          p.paymentMethod,
          p.status ?? "Completed",
        ])
      );
    } else if (tab === "raw-sales") {
      downloadCsv(
        "ceylon-oil-mill-raw-material-sales.csv",
        ["Bill No", "Date", "Material", "Buyer", "Sold KG", "Rate LKR", "Total LKR", "COGS LKR", "Payment", "Status"],
        (state.rawMaterialSales ?? []).map((r) => [
          r.billNumber,
          r.createdAt,
          r.materialName,
          r.buyerLabel,
          String(r.qtyKg),
          String(r.ratePerKg),
          String(r.totalAmountLkr),
          String(r.cogsLkr),
          r.paymentMethod,
          r.status,
        ])
      );
    } else if (tab === "stock") {
      downloadCsv(
        "ceylon-oil-mill-stock-ledger.csv",
        ["Time", "Type", "Description", "Bulk Delta L", "Packed Delta L", "Reason", "User"],
        state.stockLedger.map((s) => [
          s.timestamp,
          s.type,
          s.description,
          String(s.bulkDeltaL),
          String(s.packedDeltaL),
          s.reason,
          s.user,
        ])
      );
    } else if (tab === "expenses") {
      downloadCsv(
        "ceylon-oil-mill-expenses.csv",
        ["Date", "Category", "Description", "P&L Operating", "Method", "Amount LKR", "User"],
        state.expenses.map((e) => [
          e.date,
          e.categoryName,
          e.description,
          e.includeInPnl ? "Yes" : "Excluded (Inventory Cost)",
          e.paymentMethod,
          String(e.amountLkr),
          e.recordedBy,
        ])
      );
    } else if (tab === "payroll") {
      downloadCsv(
        "ceylon-oil-mill-payroll.csv",
        ["Date", "Staff", "Type", "Note", "Gross LKR", "Advance Settled LKR", "Net Paid LKR"],
        state.payrollRecords.map((p) => [
          p.date,
          p.staffName,
          p.kind,
          p.note,
          String(p.grossAmountLkr),
          String(p.advanceDeductedLkr),
          String(p.netPaidLkr),
        ])
      );
    } else if (tab === "cash") {
      downloadCsv(
        "ceylon-oil-mill-cash-reconciliation.csv",
        ["Time", "Type", "Source", "Description", "Amount LKR", "User"],
        [
          ...state.cashEntries.map((c) => [
            c.timestamp,
            c.type,
            c.source,
            c.description,
            String(c.amountLkr),
            c.user,
          ]),
          ["SUMMARY", "expected", "Drawer Balance", "Expected Cash", String(cashSummary.expected), "System"],
          ["SUMMARY", "counted", "Physical Count", "Counted Cash", String(cashSummary.counted), state.currentUserName],
          ["SUMMARY", "variance", "Reconciliation", "Over / Short", String(cashSummary.variance), state.currentUserName],
        ]
      );
    } else {
      downloadCsv(
        "ceylon-oil-mill-audit-logs.csv",
        ["Time", "Action", "Detail", "User", "Role"],
        state.auditLogs.map((a) => [a.timestamp, a.action, a.detail, a.user, a.role])
      );
    }
  };

  const tabs: Array<{ id: ReportTab; label: string }> = [
    { id: "sales", label: "Oil sales & bottles" },
    { id: "raw-sales", label: "Raw material sales" },
    { id: "purchases", label: "Material purchases" },
    { id: "stock", label: "Bulk stock movements" },
    { id: "expenses", label: "Expense reports" },
    { id: "payroll", label: "Payroll" },
    { id: "cash", label: "Cash reconciliation" },
    { id: "audit", label: "Audit logs" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-ink leading-tight">
            Reports &amp; controls
          </h1>
          <p className="text-xs sm:text-sm text-ink-secondary mt-1">
            Daily, weekly &amp; monthly sales, bottle quantities, liters, purchases (KG), yield, stock, expenses, payroll, cash reconciliation &amp; audit log exports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
          <Button variant="outline" size="md" onClick={handlePrintPdf}>
            <Printer className="w-4 h-4" />
            <span>Export PDF</span>
          </Button>
          <Button variant="primary" size="md" onClick={handleExport}>
            <Download className="w-4 h-4" />
            <span>Export Excel (CSV)</span>
          </Button>
        </div>
      </div>

      {/* Report Tabs (swipeable single row on mobile, wrapping cleanly on sm+) */}
      <div className="flex overflow-x-auto pb-1 sm:pb-0 sm:flex-wrap gap-2 no-scrollbar">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={cn(
              "px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer shrink-0 whitespace-nowrap",
              tab === t.id
                ? "bg-forest-900 text-white border-forest-900"
                : "bg-surface text-ink-secondary border-border hover:bg-surface-muted"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <Card className="print-report-area">
        <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-primary" />
            <span>{tabs.find((t) => t.id === tab)?.label}</span>
          </CardTitle>

          {tab === "sales" && (
            <div className="inline-flex rounded-xl bg-surface-muted border border-border p-1">
              {(["daily", "weekly", "monthly"] as SalesPeriod[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setSalesPeriod(p)}
                  className={cn(
                    "px-3 py-1 rounded-lg text-xs font-semibold capitalize cursor-pointer",
                    salesPeriod === p
                      ? "bg-forest-900 text-white"
                      : "text-ink-secondary hover:text-ink"
                  )}
                >
                  {p}
                </button>
              ))}
            </div>
          )}
        </CardHeader>

        <CardContent className="space-y-5">
          {/* Sales Period Summary + Bottle SKU Breakdown */}
          {tab === "sales" && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl bg-primary-soft border border-primary-border p-3.5">
                  <div className="text-xs text-forest-800">{periodSummary.label}</div>
                  <div className="text-xl font-bold text-forest-900 tabular-nums mt-0.5">
                    {formatLKR(periodSummary.revenue)}
                  </div>
                </div>
                <div className="rounded-xl bg-surface-muted border border-border p-3.5">
                  <div className="text-xs text-ink-secondary">Sold bottle quantity</div>
                  <div className="text-xl font-bold text-ink tabular-nums mt-0.5">
                    {periodSummary.bottles} bottles
                  </div>
                </div>
                <div className="rounded-xl bg-surface-muted border border-border p-3.5">
                  <div className="text-xs text-ink-secondary">Total oil volume sold</div>
                  <div className="text-xl font-bold text-ink tabular-nums mt-0.5">
                    {formatLiters(periodSummary.liters)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                {bottleSalesBreakdown.map((sku) => (
                  <div
                    key={sku.sizeLabel}
                    className="rounded-lg border border-border px-3 py-2 bg-surface-muted/40 text-xs"
                  >
                    <div className="font-bold text-ink">{sku.sizeLabel}</div>
                    <div className="text-ink-secondary tabular-nums mt-0.5">
                      {sku.soldQty} btls · {formatLiters(sku.liters)}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {/* Cash Reconciliation Summary */}
          {tab === "cash" && (
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <div className="rounded-xl bg-surface-muted border border-border p-3.5">
                <div className="text-xs text-ink-secondary">Inflows / Outflows</div>
                <div className="text-sm font-bold tabular-nums mt-1">
                  <span className="text-primary">+{formatLKR(cashSummary.inflows)}</span>
                  {" / "}
                  <span className="text-gold">−{formatLKR(cashSummary.outflows)}</span>
                </div>
              </div>
              <div className="rounded-xl bg-surface-muted border border-border p-3.5">
                <div className="text-xs text-ink-secondary">Expected cash</div>
                <div className="text-lg font-bold text-ink tabular-nums mt-0.5">
                  {formatLKR(cashSummary.expected)}
                </div>
              </div>
              <Input
                label="Counted cash (LKR)"
                type="number"
                value={countedCashInput}
                onChange={(e) => {
                  setCountedEdited(true);
                  setCountedCashInput(e.target.value);
                }}
              />
              <div
                className={cn(
                  "rounded-xl border p-3.5",
                  cashSummary.variance === 0
                    ? "bg-primary-soft border-primary-border"
                    : "bg-gold-soft border-gold-border"
                )}
              >
                <div className="text-xs text-ink-secondary">Reconciliation variance</div>
                <div className="text-lg font-bold text-ink tabular-nums mt-0.5">
                  {cashSummary.variance === 0
                    ? "Balanced (Rs. 0)"
                    : formatLKR(cashSummary.variance)}
                </div>
              </div>
            </div>
          )}

          <div className="overflow-x-auto border border-border rounded-xl">
            {tab === "sales" && (
              <table className="w-full text-xs">
                <thead className="bg-surface-muted text-ink-secondary">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">Bill No</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Date</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Bottles</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Volume</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Revenue</th>
                    <th className="text-right px-4 py-2.5 font-semibold">COGS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {state.salesBills.map((b) => (
                    <tr key={b.id}>
                      <td className="px-4 py-2.5 font-semibold text-ink">{b.billNumber}</td>
                      <td className="px-4 py-2.5 text-ink-muted tabular-nums">{b.createdAt}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{b.totalBottles}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{formatLiters(b.totalLiters)}</td>
                      <td className="px-4 py-2.5 text-right font-bold tabular-nums">{formatLKR(b.totalAmountLkr)}</td>
                      <td className="px-4 py-2.5 text-right text-ink-secondary tabular-nums">{formatLKR(b.totalCogsLkr)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {tab === "purchases" && (
              <table className="w-full text-xs">
                <thead className="bg-surface-muted text-ink-secondary">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">Bill No</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Supplier</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Material</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Net KG</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Rate/KG</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {state.purchaseBills.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-2.5 font-semibold text-ink">{p.billNumber}</td>
                      <td className="px-4 py-2.5 text-ink">{p.supplierName}</td>
                      <td className="px-4 py-2.5 text-ink-secondary">{p.materialName}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{p.netWeightKg} kg</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{formatLKR(p.ratePerKg)}</td>
                      <td className="px-4 py-2.5 text-right font-bold tabular-nums">{formatLKR(p.totalAmountLkr)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {tab === "raw-sales" && (
              <table className="w-full text-xs">
                <thead className="bg-surface-muted text-ink-secondary">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">Bill No</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Date</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Material</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Buyer</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Sold KG</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Revenue</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {(state.rawMaterialSales ?? []).map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-2.5 font-semibold text-ink">{r.billNumber}</td>
                      <td className="px-4 py-2.5 text-ink-muted tabular-nums">{r.createdAt}</td>
                      <td className="px-4 py-2.5 text-ink">{r.materialName}</td>
                      <td className="px-4 py-2.5 text-ink-secondary">{r.buyerLabel}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{r.qtyKg} kg</td>
                      <td className="px-4 py-2.5 text-right font-bold text-primary tabular-nums">{formatLKR(r.totalAmountLkr)}</td>
                      <td className="px-4 py-2.5">
                        <Badge variant={r.status === "Cancelled" ? "danger" : "primary"}>
                          {r.status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {tab === "stock" && (
              <table className="w-full text-xs">
                <thead className="bg-surface-muted text-ink-secondary">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">Time</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Movement</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Bulk Δ</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Packed Δ</th>
                    <th className="text-left px-4 py-2.5 font-semibold">User</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {state.stockLedger.map((s) => (
                    <tr key={s.id}>
                      <td className="px-4 py-2.5 text-ink-muted tabular-nums">{s.timestamp}</td>
                      <td className="px-4 py-2.5 text-ink font-medium">{s.description}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{s.bulkDeltaL} L</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{s.packedDeltaL} L</td>
                      <td className="px-4 py-2.5 text-ink-secondary">{s.user}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {tab === "expenses" && (
              <table className="w-full text-xs">
                <thead className="bg-surface-muted text-ink-secondary">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">Date</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Category</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Description</th>
                    <th className="text-left px-4 py-2.5 font-semibold">P&amp;L Rule</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {state.expenses.map((e) => (
                    <tr key={e.id}>
                      <td className="px-4 py-2.5 text-ink-muted tabular-nums">{e.date}</td>
                      <td className="px-4 py-2.5 font-semibold text-ink">{e.categoryName}</td>
                      <td className="px-4 py-2.5 text-ink-secondary">{e.description}</td>
                      <td className="px-4 py-2.5">
                        <Badge variant={e.includeInPnl ? "primary" : "gold"}>
                          {e.includeInPnl ? "Operating P&L" : "Inventory Cost"}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold tabular-nums">{formatLKR(e.amountLkr)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {tab === "payroll" && (
              <table className="w-full text-xs">
                <thead className="bg-surface-muted text-ink-secondary">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">Date</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Staff</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Type / Note</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Gross</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Adv. Settled</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Net Paid</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {state.payrollRecords.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-2.5 text-ink-muted tabular-nums">{p.date}</td>
                      <td className="px-4 py-2.5 font-semibold text-ink">{p.staffName}</td>
                      <td className="px-4 py-2.5">
                        <Badge variant={p.kind === "Advance" ? "gold" : "primary"}>
                          {p.note?.trim() || p.kind}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{formatLKR(p.grossAmountLkr)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-gold">
                        {p.advanceDeductedLkr > 0 ? formatLKR(p.advanceDeductedLkr) : "—"}
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold tabular-nums">{formatLKR(p.netPaidLkr)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {tab === "cash" && (
              <table className="w-full text-xs">
                <thead className="bg-surface-muted text-ink-secondary">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">Time</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Source</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Description</th>
                    <th className="text-left px-4 py-2.5 font-semibold">User</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {state.cashEntries.map((c) => (
                    <tr key={c.id}>
                      <td className="px-4 py-2.5 text-ink-muted tabular-nums">{c.timestamp}</td>
                      <td className="px-4 py-2.5">
                        <Badge variant={c.type === "inflow" ? "primary" : "gold"}>
                          {c.source}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 text-ink">{c.description}</td>
                      <td className="px-4 py-2.5 text-ink-secondary">{c.user}</td>
                      <td
                        className={cn(
                          "px-4 py-2.5 text-right font-bold tabular-nums",
                          c.type === "inflow" ? "text-primary" : "text-red-700"
                        )}
                      >
                        {c.type === "inflow" ? "+" : "−"} {formatLKR(c.amountLkr)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {tab === "audit" && (
              <table className="w-full text-xs">
                <thead className="bg-surface-muted text-ink-secondary">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">Timestamp</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Action</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Detail</th>
                    <th className="text-left px-4 py-2.5 font-semibold">User</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {state.auditLogs.map((a) => (
                    <tr key={a.id}>
                      <td className="px-4 py-2.5 text-ink-muted tabular-nums">{a.timestamp}</td>
                      <td className="px-4 py-2.5 font-mono text-[11px] font-semibold text-primary">{a.action}</td>
                      <td className="px-4 py-2.5 text-ink">{a.detail}</td>
                      <td className="px-4 py-2.5 text-ink-secondary">{a.user} ({a.role})</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
