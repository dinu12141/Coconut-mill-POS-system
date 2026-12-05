import { useMemo, useRef, useState } from "react";
import { Ban, Printer, RotateCcw, Search } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { ReceiptModal, type ReceiptTarget } from "@/features/pos/ReceiptModal";
import { ReturnsModal } from "@/features/pos/ReturnsModal";
import { hasPermission } from "@/lib/rbac";
import { formatLiters, formatLKR } from "@/lib/utils";
import { sanitizeSearchQuery } from "@/lib/validation";
import { useMillStore } from "@/store/millStore";
import type { SaleBill } from "@/types/system";

interface SalesHistoryScreenProps {
  initialReturnMode?: boolean;
  initialReceiptMode?: boolean;
}

export function SalesHistoryScreen({
  initialReturnMode = false,
  initialReceiptMode = false,
}: SalesHistoryScreenProps) {
  const { state, cancelSale } = useMillStore();
  const [search, setSearch] = useState("");
  const [receiptTarget, setReceiptTarget] = useState<ReceiptTarget | null>(
    initialReceiptMode && state.salesBills[0]
      ? { kind: "sale", bill: state.salesBills[0], isReprint: true }
      : null
  );
  const [returnBill, setReturnBill] = useState<SaleBill | null>(
    initialReturnMode ? (state.salesBills[0] ?? null) : null
  );
  const [voidBill, setVoidBill] = useState<SaleBill | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [voidError, setVoidError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const postingRef = useRef(false);
  const canVoidSale = hasPermission(state.role, "pos:void");

  const filteredBills = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return state.salesBills;
    return state.salesBills.filter(
      (b) =>
        b.billNumber.toLowerCase().includes(q) ||
        b.customerLabel.toLowerCase().includes(q) ||
        b.cashierName.toLowerCase().includes(q)
    );
  }, [state.salesBills, search]);

  const handleConfirmVoid = () => {
    if (!voidBill || postingRef.current || submitting) return;
    postingRef.current = true;
    setSubmitting(true);
    setVoidError("");
    const res = cancelSale({
      clientTxnId: `void-sale-${voidBill.id}-${Date.now()}`,
      saleId: voidBill.id,
      reason: voidReason,
    });
    postingRef.current = false;
    setSubmitting(false);
    if (!res.ok) {
      setVoidError(res.error ?? "Unable to cancel sale.");
      return;
    }
    setVoidBill(null);
    setVoidReason("");
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-ink leading-tight">
            Sales history
          </h1>
          <p className="text-xs sm:text-sm text-ink-secondary mt-1">
            Completed sales bills, 80 mm receipt reprints (no stock change), and controlled bottle returns.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            maxLength={64}
            value={search}
            onChange={(e) => setSearch(sanitizeSearchQuery(e.target.value))}
            placeholder="Search bill no or customer…"
            className="w-full h-10 pl-9 pr-3 rounded-xl border border-border bg-surface text-sm text-ink focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Sales bills ({filteredBills.length})</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto border border-border rounded-xl">
            <table className="w-full text-xs">
              <thead className="bg-surface-muted text-ink-secondary">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">Bill No</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Date &amp; Time</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Customer</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Bottles</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Volume</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Total</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Status</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredBills.map((bill) => (
                  <tr key={bill.id} className="hover:bg-surface-muted/40">
                    <td className="px-4 py-3 font-bold text-ink tabular-nums">
                      {bill.billNumber}
                    </td>
                    <td className="px-4 py-3 text-ink-muted tabular-nums">
                      {bill.createdAt}
                    </td>
                    <td className="px-4 py-3 text-ink">{bill.customerLabel}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {bill.totalBottles}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {formatLiters(bill.totalLiters)}
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-ink tabular-nums">
                      <div>{formatLKR(bill.totalAmountLkr)}</div>
                      {(bill.discountLkr ?? 0) > 0 && (
                        <div className="text-[10px] font-normal text-ink-muted">
                          Disc: {formatLKR(bill.discountLkr ?? 0)}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          bill.status === "Completed"
                            ? "primary"
                            : bill.status === "Partial Return"
                              ? "gold"
                              : "danger"
                        }
                      >
                        {bill.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setReceiptTarget({
                            kind: "sale",
                            bill,
                            isReprint: true,
                          })
                        }
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Reprint</span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={
                          bill.status === "Returned" || bill.status === "Cancelled"
                        }
                        onClick={() => setReturnBill(bill)}
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Return</span>
                      </Button>
                      {canVoidSale && (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={
                            bill.status === "Returned" || bill.status === "Cancelled"
                          }
                          onClick={() => {
                            setVoidBill(bill);
                            setVoidReason("");
                            setVoidError("");
                          }}
                        >
                          <Ban className="w-3.5 h-3.5 text-red-600" />
                          <span>Void</span>
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Returns Ledger */}
      {state.saleReturns.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>23 · Bottle returns &amp; refunds log</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto border border-border rounded-xl">
              <table className="w-full text-xs">
                <thead className="bg-surface-muted text-ink-secondary">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">Date</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Bill</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Item</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Qty returned</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Refund</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {state.saleReturns.map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-2.5 text-ink-muted tabular-nums">
                        {r.createdAt}
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-ink">
                        {r.billNumber}
                      </td>
                      <td className="px-4 py-2.5 text-ink">{r.sizeLabel}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        +{r.qtyReturned}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-bold text-gold">
                        {formatLKR(r.refundAmountLkr)} ({r.refundMethod})
                      </td>
                      <td className="px-4 py-2.5 text-ink-secondary">{r.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      <ReceiptModal
        target={receiptTarget}
        onClose={() => setReceiptTarget(null)}
      />

      <ReturnsModal bill={returnBill} onClose={() => setReturnBill(null)} />

      <Modal
        open={Boolean(voidBill)}
        onClose={() => setVoidBill(null)}
        title={`Void / Cancel Sale (${voidBill?.billNumber ?? ""})`}
        subtitle="Restores remaining unreturned bottles to inventory, reverses remaining cash drawer inflow, and preserves an immutable audit record."
        size="sm"
      >
        <div className="space-y-4">
          <Input
            label="Mandatory cancellation reason"
            maxLength={140}
            value={voidReason}
            onChange={(e) => setVoidReason(e.target.value)}
            placeholder="e.g. Wrong bill entry, duplicate customer bill"
          />
          {voidError && (
            <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {voidError}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <Button
              variant="outline"
              size="md"
              disabled={submitting}
              onClick={() => setVoidBill(null)}
            >
              Cancel
            </Button>
            <Button
              variant="gold"
              size="md"
              disabled={submitting}
              onClick={handleConfirmVoid}
            >
              <Ban className="w-4 h-4" />
              <span>{submitting ? "Voiding..." : "Confirm void sale"}</span>
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
