import { useRef, useState, type FormEvent } from "react";
import { ArrowRight, Ban, Banknote, PackageCheck, ShoppingBag } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { calculateRawSaleTotals } from "@/lib/accounting";
import { hasPermission } from "@/lib/rbac";
import { createUniqueId, formatLKR, formatWeightKg } from "@/lib/utils";
import { useMillStore } from "@/store/millStore";
import type { MaterialId, NavRouteId, RawMaterialSale } from "@/types/system";

interface RawMaterialsScreenProps {
  onNavigate: (route: NavRouteId) => void;
}

export function RawMaterialsScreen({ onNavigate }: RawMaterialsScreenProps) {
  const {
    state,
    totalRawMaterialsKg,
    recordRawMaterialSale,
    cancelRawMaterialSale,
  } = useMillStore();

  const [materialId, setMaterialId] = useState<MaterialId>("amu-pol");
  const [qtyKgInput, setQtyKgInput] = useState("");
  const [rateInput, setRateInput] = useState(
    String(state.rawMaterials[0]?.currentRatePerKg ?? 120)
  );
  const [buyerLabel, setBuyerLabel] = useState("Walk-in Buyer");
  const [paymentMethod, setPaymentMethod] = useState<
    "Cash" | "Card" | "Bank Transfer"
  >("Cash");
  const [note, setNote] = useState("");
  const [saleError, setSaleError] = useState("");
  const [saleSuccess, setSaleSuccess] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const postingRef = useRef(false);

  const [voidTarget, setVoidTarget] = useState<RawMaterialSale | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [voidError, setVoidError] = useState("");
  const [voidSubmitting, setVoidSubmitting] = useState(false);

  const canVoid = hasPermission(state.role, "pos:void");
  const selectedMat = state.rawMaterials.find((m) => m.id === materialId);
  const qtyNum = Number(qtyKgInput);
  const rateNum = Number(rateInput);
  const previewCalc =
    qtyKgInput.trim().length > 0
      ? calculateRawSaleTotals(
          qtyNum,
          rateNum,
          selectedMat?.avgCostPerKg ?? selectedMat?.currentRatePerKg ?? 0
        )
      : null;

  const handleMaterialSelect = (nextId: MaterialId) => {
    setMaterialId(nextId);
    const mat = state.rawMaterials.find((m) => m.id === nextId);
    if (mat) setRateInput(String(mat.currentRatePerKg));
    setSaleError("");
  };

  const handleSellSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (postingRef.current || submitting) return;
    postingRef.current = true;
    setSubmitting(true);
    setSaleError("");
    setSaleSuccess("");

    const res = recordRawMaterialSale({
      clientTxnId: createUniqueId("rsale"),
      materialId,
      qtyKg: qtyNum,
      ratePerKg: rateNum,
      buyerLabel,
      paymentMethod,
      note,
    });

    postingRef.current = false;
    setSubmitting(false);

    if (!res.ok || !res.data) {
      setSaleError(res.error ?? "Unable to record raw material sale.");
      return;
    }

    setQtyKgInput("");
    setNote("");
    setBuyerLabel("Walk-in Buyer");
    setSaleSuccess(
      `${res.data.billNumber}: Sold ${res.data.qtyKg} kg ${res.data.materialName} for ${formatLKR(res.data.totalAmountLkr)} (${res.data.paymentMethod === "Cash" ? "Added to Cash Register & P&L" : "Added to Revenue & P&L"}).`
    );
  };

  const handleConfirmVoid = () => {
    if (!voidTarget || voidSubmitting) return;
    setVoidSubmitting(true);
    setVoidError("");
    const res = cancelRawMaterialSale({
      clientTxnId: createUniqueId(`void-raw-${voidTarget.id}`),
      rawSaleId: voidTarget.id,
      reason: voidReason,
    });
    setVoidSubmitting(false);
    if (!res.ok) {
      setVoidError(res.error ?? "Unable to cancel raw material sale.");
      return;
    }
    setVoidTarget(null);
    setVoidReason("");
  };

  const rawSales = state.rawMaterialSales ?? [];
  const totalRawSalesRevenue = rawSales
    .filter((s) => s.status !== "Cancelled")
    .reduce((sum, s) => sum + s.totalAmountLkr, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-ink leading-tight">
            Raw materials
          </h1>
          <p className="text-xs sm:text-sm text-ink-secondary mt-1">
            Real-time KG stock for Amu pol, DC coconut, and Koppara. Buying increases stock; selling deducts stock and records revenue. Total in store:{" "}
            <span className="font-semibold text-ink tabular-nums">
              {formatWeightKg(totalRawMaterialsKg)}
            </span>
          </p>
        </div>

        <Button
          variant="primary"
          size="md"
          onClick={() => onNavigate("purchasing")}
        >
          <span>Buy coconut (Increase stock)</span>
          <ArrowRight className="w-4 h-4" />
        </Button>
      </div>

      {/* 3 Material Stock Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {state.rawMaterials.map((mat) => {
          const isLow = mat.stockKg <= mat.lowStockThresholdKg;
          return (
            <Card key={mat.id} className="p-5 space-y-3">
              <div className="flex items-start justify-between">
                <div>
                  <div className="text-base font-bold text-ink">{mat.name}</div>
                  <div className="text-xs text-ink-muted">{mat.sinhalaName}</div>
                </div>
                <Badge variant={isLow ? "gold" : "primary"}>
                  {isLow ? "Low stock" : "In stock"}
                </Badge>
              </div>

              <div className="text-3xl font-bold text-ink tabular-nums">
                {mat.stockKg} kg
              </div>

              <div className="pt-2 border-t border-border flex items-center justify-between text-xs text-ink-secondary">
                <span>Buy rate: {formatLKR(mat.currentRatePerKg)}/KG</span>
                <span className="tabular-nums">
                  Received today: {mat.receivedTodayKg} kg
                </span>
              </div>
            </Card>
          );
        })}
      </div>

      {/* Sell Raw Material (Coconut Sale -> Stock Deduct + Cash & P&L Inflow) */}
      <Card>
        <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-primary" />
              <span>Sell raw material (Amu pol / DC coconut / Koppara)</span>
            </CardTitle>
            <p className="text-xs text-ink-muted mt-0.5">
              පොල් විකුණන විට stock එක අඩු වී මුදල් Cash Register සහ Profit &amp; Loss reports වලට ස්වයංක්‍රීයව එකතු වේ.
            </p>
          </div>
          {totalRawSalesRevenue > 0 && (
            <Badge variant="primary" className="tabular-nums">
              Total raw sales: {formatLKR(totalRawSalesRevenue)}
            </Badge>
          )}
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSellSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 items-end">
              <Select
                label="Raw material"
                value={materialId}
                onChange={(e) =>
                  handleMaterialSelect(e.target.value as MaterialId)
                }
              >
                {state.rawMaterials.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.stockKg} kg avail)
                  </option>
                ))}
              </Select>

              <Input
                label="Weight sold (KG)"
                type="number"
                step="0.001"
                min="0.001"
                value={qtyKgInput}
                onChange={(e) => setQtyKgInput(e.target.value)}
                placeholder={`Max ${selectedMat?.stockKg ?? 0} kg`}
              />

              <Input
                label="Selling price / KG (LKR)"
                type="number"
                step="0.5"
                min="1"
                value={rateInput}
                onChange={(e) => setRateInput(e.target.value)}
              />

              <Input
                label="Buyer name"
                maxLength={60}
                value={buyerLabel}
                onChange={(e) => setBuyerLabel(e.target.value)}
                placeholder="Walk-in Buyer"
              />

              <Select
                label="Payment method"
                value={paymentMethod}
                onChange={(e) =>
                  setPaymentMethod(
                    e.target.value as "Cash" | "Card" | "Bank Transfer"
                  )
                }
              >
                <option value="Cash">Cash (Add to drawer)</option>
                <option value="Card">Card</option>
                <option value="Bank Transfer">Bank Transfer</option>
              </Select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex-1 min-w-0 sm:min-w-[220px]">
                <Input
                  label="Note (optional)"
                  maxLength={100}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Wholesale coconut sale"
                />
              </div>

              <div className="flex items-center gap-4 pt-4">
                <div className="text-right">
                  <div className="text-[11px] text-ink-muted">Sale total</div>
                  <div className="text-xl font-bold text-forest-900 tabular-nums">
                    {previewCalc?.ok && previewCalc.totalAmountLkr
                      ? formatLKR(previewCalc.totalAmountLkr)
                      : "Rs. 0"}
                  </div>
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  disabled={submitting || qtyKgInput.trim().length === 0}
                >
                  <Banknote className="w-4 h-4" />
                  <span>{submitting ? "Saving..." : "Record raw sale"}</span>
                </Button>
              </div>
            </div>

            {saleError && (
              <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {saleError}
              </p>
            )}
            {saleSuccess && (
              <p className="text-xs font-medium text-forest-900 bg-primary-soft border border-primary-border rounded-lg px-3 py-2">
                {saleSuccess}
              </p>
            )}
          </form>
        </CardContent>
      </Card>

      {/* Raw Material Sales History */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Raw material sales history ({rawSales.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {rawSales.length === 0 ? (
            <div className="py-8 text-center text-xs text-ink-muted border border-dashed border-border rounded-xl bg-surface-muted/40">
              No raw material sales recorded yet. Use the form above when selling Amu pol, DC coconut, or Koppara directly.
            </div>
          ) : (
            <div className="overflow-x-auto border border-border rounded-xl">
              <table className="w-full text-xs">
                <thead className="bg-surface-muted text-ink-secondary">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">Bill No</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Date</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Material</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Buyer</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Sold KG</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Rate/KG</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Revenue</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Status</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rawSales.map((s) => (
                    <tr
                      key={s.id}
                      className={s.status === "Cancelled" ? "opacity-60" : undefined}
                    >
                      <td className="px-4 py-2.5 font-bold text-ink">{s.billNumber}</td>
                      <td className="px-4 py-2.5 text-ink-muted tabular-nums">
                        {s.createdAt}
                      </td>
                      <td className="px-4 py-2.5 text-ink">{s.materialName}</td>
                      <td className="px-4 py-2.5 text-ink-secondary">
                        {s.buyerLabel} ({s.paymentMethod})
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {s.qtyKg} kg
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {formatLKR(s.ratePerKg)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold text-primary tabular-nums">
                        {formatLKR(s.totalAmountLkr)}
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge
                          variant={s.status === "Cancelled" ? "danger" : "primary"}
                        >
                          {s.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {canVoid && s.status !== "Cancelled" && (
                          <button
                            type="button"
                            onClick={() => {
                              setVoidTarget(s);
                              setVoidReason("");
                              setVoidError("");
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            <span>Void</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Incoming Lots Table */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <PackageCheck className="w-4 h-4 text-primary" />
            <span>Incoming coconut lots (Purchases)</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto border border-border rounded-xl">
            <table className="w-full text-xs">
              <thead className="bg-surface-muted text-ink-secondary">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">Date</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Bill</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Material</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Supplier</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Gross</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Tare</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Net added</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {state.purchaseBills.map((b) => (
                  <tr
                    key={b.id}
                    className={b.status === "Cancelled" ? "opacity-60" : undefined}
                  >
                    <td className="px-4 py-2.5 text-ink-muted tabular-nums">
                      {b.createdAt}
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-ink">
                      {b.billNumber}
                      {b.status === "Cancelled" && (
                        <span className="ml-1.5 text-[10px] text-red-600">(Voided)</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-ink">{b.materialName}</td>
                    <td className="px-4 py-2.5 text-ink-secondary">
                      {b.supplierName}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {b.grossWeightKg} kg
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {b.tareWeightKg} kg
                    </td>
                    <td className="px-4 py-2.5 text-right font-bold text-primary tabular-nums">
                      +{b.netWeightKg} kg
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Void Raw Sale Modal */}
      <Modal
        open={Boolean(voidTarget)}
        onClose={() => setVoidTarget(null)}
        title={`Void Raw Sale ${voidTarget?.billNumber ?? ""}`}
        subtitle="Restores sold KG back to raw material stock and reverses Cash Register entry."
        size="sm"
      >
        <div className="space-y-4">
          <Input
            label="Reason for cancellation"
            maxLength={140}
            value={voidReason}
            onChange={(e) => setVoidReason(e.target.value)}
            placeholder="e.g. Wrong weight entered, buyer cancelled"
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
              onClick={() => setVoidTarget(null)}
              disabled={voidSubmitting}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="md"
              onClick={handleConfirmVoid}
              disabled={voidSubmitting}
            >
              {voidSubmitting ? "Reversing..." : "Confirm void"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
