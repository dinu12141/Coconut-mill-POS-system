import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Ban,
  ChevronDown,
  ChevronUp,
  CornerDownLeft,
  Lock,
  Printer,
  Tags,
  UserPlus,
} from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { ReceiptModal, type ReceiptTarget } from "@/features/pos/ReceiptModal";
import { calculatePurchaseTotals } from "@/lib/accounting";
import { hasPermission } from "@/lib/rbac";
import { cn, createUniqueId, formatLKR } from "@/lib/utils";
import { useMillStore } from "@/store/millStore";
import type { MaterialId, NavRouteId, PurchaseBill } from "@/types/system";
import { PurchasePricesModal } from "./PurchasePricesModal";

interface PurchasingScreenProps {
  onNavigate: (route: NavRouteId) => void;
  initialShowPrices?: boolean;
}

function createPurchaseTxnId(): string {
  return createUniqueId("pur-txn");
}

export function PurchasingScreen({
  onNavigate,
  initialShowPrices = false,
}: PurchasingScreenProps) {
  const { state, confirmPurchase, cancelPurchase } = useMillStore();
  const [sellerMode, setSellerMode] = useState<"registered" | "walkin">(
    "walkin"
  );
  const [supplierId, setSupplierId] = useState(state.suppliers[0]?.id ?? "");
  const [walkInName, setWalkInName] = useState("");
  const [materialId, setMaterialId] = useState<MaterialId>("amu-pol");
  const [grossInput, setGrossInput] = useState("");
  const [tareInput, setTareInput] = useState("0");
  const [rateInput, setRateInput] = useState("115.00");
  const [paymentMethod, setPaymentMethod] = useState<"Cash" | "Credit">("Cash");
  const [reference, setReference] = useState("Delivery at mill");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [draftTxnId, setDraftTxnId] = useState<string>(createPurchaseTxnId);
  const [error, setError] = useState("");
  const [pricesOpen, setPricesOpen] = useState(initialShowPrices);
  const [receiptTarget, setReceiptTarget] = useState<ReceiptTarget | null>(null);
  const [voidPurchase, setVoidPurchase] = useState<PurchaseBill | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [voidError, setVoidError] = useState("");
  const [voidSubmitting, setVoidSubmitting] = useState(false);
  const postingRef = useRef(false);
  const kgInputRef = useRef<HTMLInputElement>(null);
  const canVoidPurchase = hasPermission(state.role, "purchase:void");

  useEffect(() => {
    setPricesOpen(initialShowPrices);
  }, [initialShowPrices]);

  const selectedMaterial = state.rawMaterials.find((m) => m.id === materialId);
  const isAdmin = hasPermission(state.role, "purchase:override-rate");

  useEffect(() => {
    if (selectedMaterial) {
      setRateInput(selectedMaterial.currentRatePerKg.toFixed(2));
    }
  }, [selectedMaterial?.id, selectedMaterial?.currentRatePerKg]);

  const focusKgInput = () => {
    window.setTimeout(() => {
      kgInputRef.current?.focus();
      kgInputRef.current?.select();
    }, 10);
  };

  const handleMaterialChange = (nextId: MaterialId) => {
    setMaterialId(nextId);
    const mat = state.rawMaterials.find((m) => m.id === nextId);
    if (mat) setRateInput(mat.currentRatePerKg.toFixed(2));
    focusKgInput();
  };

  const gross = Number(grossInput);
  const tare = Number(tareInput || 0);
  const rate = Number(rateInput);

  const sellerMissingError =
    sellerMode === "walkin" &&
    paymentMethod === "Credit" &&
    walkInName.trim().length < 2
      ? "Credit purchases require a supplier or seller name."
      : "";

  const hasEnteredWeight = grossInput.trim().length > 0;
  const purchaseCalc = calculatePurchaseTotals(
    hasEnteredWeight ? gross : 1,
    Number.isFinite(tare) ? tare : 0,
    rate
  );
  const weightValidationError = !hasEnteredWeight
    ? ""
    : purchaseCalc.ok
      ? ""
      : purchaseCalc.error ?? "Invalid weights or rate.";

  const net =
    hasEnteredWeight && purchaseCalc.ok ? (purchaseCalc.netWeightKg ?? 0) : 0;
  const amountPayable =
    hasEnteredWeight && purchaseCalc.ok ? (purchaseCalc.totalAmountLkr ?? 0) : 0;

  const handleConfirmVoidPurchase = () => {
    if (!voidPurchase || voidSubmitting) return;
    setVoidSubmitting(true);
    setVoidError("");
    const res = cancelPurchase({
      clientTxnId: `void-pur-${voidPurchase.id}-${Date.now()}`,
      purchaseId: voidPurchase.id,
      reason: voidReason,
    });
    setVoidSubmitting(false);
    if (!res.ok) {
      setVoidError(res.error ?? "Unable to cancel purchase.");
      return;
    }
    setVoidPurchase(null);
    setVoidReason("");
  };

  const handleConfirm = (e?: FormEvent) => {
    e?.preventDefault();
    if (!hasEnteredWeight) {
      setError("Enter the coconut weight in KG first.");
      focusKgInput();
      return;
    }
    if (postingRef.current || weightValidationError || sellerMissingError) return;
    postingRef.current = true;
    setError("");

    const resolvedWalkIn =
      sellerMode === "walkin"
        ? walkInName.trim() || "Walk-in Seller"
        : undefined;

    const res = confirmPurchase({
      clientTxnId: draftTxnId,
      supplierId: sellerMode === "registered" ? supplierId : undefined,
      walkInSupplierName: resolvedWalkIn,
      materialId,
      grossWeightKg: gross,
      tareWeightKg: Number.isFinite(tare) ? tare : 0,
      ratePerKg: rate,
      paymentMethod,
      reference,
    });

    if (!res.ok || !res.data) {
      setError(res.error ?? "Unable to confirm purchase.");
      postingRef.current = false;
      return;
    }

    postingRef.current = false;
    setDraftTxnId(createPurchaseTxnId());
    setGrossInput("");
    setTareInput("0");
    if (sellerMode === "walkin") {
      setWalkInName("");
    }
    if (state.hardware.autoPrintReceipt) {
      setReceiptTarget({ kind: "purchase", bill: res.data, isReprint: false });
    } else {
      focusKgInput();
    }
  };

  return (
    <div className="space-y-6">
      {/* Header + Sell Oil / Purchase Coconut Tabs */}
      <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-ink leading-tight">
            Purchase by weight
          </h1>
          <p className="text-xs sm:text-sm text-ink-secondary mt-1">
            Record net KG, purchase rate and supplier payment.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
          <div className="inline-flex rounded-xl bg-surface border border-border p-1">
            <button
              type="button"
              onClick={() => onNavigate("sales-pos")}
              className="px-3 sm:px-4 py-1.5 rounded-lg text-xs font-semibold text-ink-secondary hover:text-ink cursor-pointer"
            >
              Sell Oil
            </button>
            <button
              type="button"
              className="px-3 sm:px-4 py-1.5 rounded-lg text-xs font-semibold bg-forest-900 text-white cursor-pointer"
            >
              Purchase Coconut
            </button>
          </div>

          <Button
            variant="outline"
            size="md"
            onClick={() => setPricesOpen(true)}
          >
            <Tags className="w-4 h-4 text-gold" />
            <span>Purchase prices</span>
            {!isAdmin && <Lock className="w-3.5 h-3.5 text-ink-muted" />}
          </Button>
        </div>
      </div>

      {/* Quick Daily Material Rate Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {state.rawMaterials.map((mat) => {
          const active = mat.id === materialId;
          return (
            <button
              key={mat.id}
              type="button"
              onClick={() => handleMaterialChange(mat.id)}
              className={cn(
                "rounded-xl border px-4 py-3 text-left flex items-center justify-between transition-colors cursor-pointer",
                active
                  ? "bg-primary-soft border-primary text-forest-900"
                  : "bg-surface border-border hover:bg-surface-muted"
              )}
            >
              <div>
                <div className="text-sm font-bold text-ink">{mat.name}</div>
                <div className="text-[11px] text-ink-muted">{mat.sinhalaName}</div>
              </div>
              <div className="text-right">
                <div className="text-sm font-bold text-primary tabular-nums">
                  {formatLKR(mat.currentRatePerKg)} / KG
                </div>
                <div className="text-[11px] text-ink-muted tabular-nums">
                  Stock: {mat.stockKg} kg
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Main 2-Column Quick Purchase Form + Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <Card className="lg:col-span-8">
          <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <CardTitle>Quick purchase bill</CardTitle>
              <p className="text-xs text-ink-muted mt-0.5">
                1. Tap coconut type above &rarr; 2. Type KG &rarr; 3. Press{" "}
                <kbd className="px-1.5 py-0.5 rounded bg-surface-muted border border-border text-[10px] font-semibold">
                  Enter
                </kbd>{" "}
                or tap Confirm.
              </p>
            </div>
            <span className="self-start sm:self-auto shrink-0 text-xs font-bold text-primary bg-primary-soft border border-primary-border px-2.5 py-1 rounded-lg tabular-nums">
              {selectedMaterial?.name} · {formatLKR(Number.isFinite(rate) ? rate : 0)}/KG
            </span>
          </CardHeader>

          <CardContent>
            <form onSubmit={handleConfirm} className="space-y-4">
              {/* Primary Fast Input: Weight in KG */}
              <div className="rounded-xl border border-primary/25 bg-primary-soft/35 p-3.5 sm:p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <label
                    htmlFor="quick-purchase-kg"
                    className="text-xs font-semibold uppercase tracking-wide text-forest-900"
                  >
                    Weight (KG) — {selectedMaterial?.name} ({selectedMaterial?.sinhalaName})
                  </label>
                  <span className="text-xs font-bold text-ink tabular-nums">
                    Total: {formatLKR(amountPayable)}
                  </span>
                </div>
                <input
                  ref={kgInputRef}
                  id="quick-purchase-kg"
                  type="number"
                  inputMode="decimal"
                  step="0.001"
                  min="0"
                  autoFocus={typeof window !== "undefined" && window.innerWidth >= 1024}
                  value={grossInput}
                  onChange={(e) => {
                    setError("");
                    setGrossInput(e.target.value);
                  }}
                  placeholder="Type KG (e.g. 95)"
                  className="w-full h-13 sm:h-14 px-3.5 sm:px-4 rounded-xl border border-border bg-surface text-xl sm:text-2xl font-bold text-ink placeholder:text-sm sm:placeholder:text-base placeholder:font-normal placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary tabular-nums"
                />
              </div>

              {/* Compact Seller + Payment Row */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                <div className="sm:col-span-7 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="block text-xs font-medium text-ink-secondary">
                      Seller / Supplier {paymentMethod === "Cash" ? "(optional)" : "(required)"}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setSellerMode((m) =>
                          m === "registered" ? "walkin" : "registered"
                        )
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:text-primary-hover cursor-pointer"
                    >
                      <UserPlus className="w-3 h-3" />
                      <span>
                        {sellerMode === "registered"
                          ? "Walk-in seller"
                          : "Select saved supplier"}
                      </span>
                    </button>
                  </div>

                  {sellerMode === "registered" ? (
                    <Select
                      aria-label="Supplier"
                      value={supplierId}
                      onChange={(e) => setSupplierId(e.target.value)}
                    >
                      {state.suppliers.map((sup) => (
                        <option key={sup.id} value={sup.id}>
                          {sup.name} / {sup.code}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <Input
                      aria-label="Seller name"
                      maxLength={60}
                      value={walkInName}
                      onChange={(e) => setWalkInName(e.target.value)}
                      placeholder="Walk-in Seller (leave blank or type name)"
                    />
                  )}
                </div>

                <div className="sm:col-span-5 space-y-1.5">
                  <span className="block text-xs font-medium text-ink-secondary">
                    Payment
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {(["Cash", "Credit"] as const).map((pm) => (
                      <button
                        key={pm}
                        type="button"
                        onClick={() => setPaymentMethod(pm)}
                        className={cn(
                          "h-10 rounded-lg border text-xs font-semibold transition-colors cursor-pointer",
                          paymentMethod === pm
                            ? "bg-forest-900 text-white border-forest-900"
                            : "bg-surface text-ink-secondary border-border hover:bg-surface-muted"
                        )}
                      >
                        {pm}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Collapsible Optional Fields (Tare, Rate Override, Reference) */}
              <div>
                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer"
                >
                  {showAdvanced ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                  <span>
                    Tare weight ({tare} kg), rate &amp; reference options
                  </span>
                </button>

                {showAdvanced && (
                  <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-3 border-t border-border">
                    <Input
                      label="Tare weight (KG)"
                      type="number"
                      inputMode="decimal"
                      step="0.001"
                      min="0"
                      value={tareInput}
                      onChange={(e) => setTareInput(e.target.value)}
                    />

                    <Input
                      label="Rate / KG (LKR)"
                      type="number"
                      inputMode="decimal"
                      step="0.5"
                      min="1"
                      value={rateInput}
                      readOnly={!isAdmin}
                      onChange={(e) => setRateInput(e.target.value)}
                      hint={isAdmin ? undefined : "Locked to Admin"}
                    />

                    <Input
                      label="Reference"
                      maxLength={80}
                      value={reference}
                      onChange={(e) => setReference(e.target.value)}
                      placeholder="Delivery at mill"
                    />
                  </div>
                )}
              </div>

              {(weightValidationError || sellerMissingError || error) && (
                <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {weightValidationError || sellerMissingError || error}
                </p>
              )}

              <Button
                type="submit"
                variant="primary"
                size="pos"
                className="w-full"
                disabled={Boolean(
                  !hasEnteredWeight || weightValidationError || sellerMissingError
                )}
              >
                <CornerDownLeft className="w-4 h-4" />
                <span>Confirm purchase &amp; print (Enter)</span>
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Right: Purchase Summary */}
        <Card className="lg:col-span-4">
          <CardHeader className="pb-2">
            <CardTitle>Purchase summary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <ul className="divide-y divide-border text-sm">
              <li className="py-2.5 flex justify-between">
                <span className="text-ink-secondary">Gross weight</span>
                <span className="font-semibold text-ink tabular-nums">
                  {hasEnteredWeight && Number.isFinite(gross) ? gross : 0} kg
                </span>
              </li>
              <li className="py-2.5 flex justify-between">
                <span className="text-ink-secondary">Tare weight</span>
                <span className="font-semibold text-ink tabular-nums">
                  {Number.isFinite(tare) ? tare : 0} kg
                </span>
              </li>
              <li className="py-2.5 flex justify-between">
                <span className="text-ink-secondary">Net weight</span>
                <span className="font-semibold text-ink tabular-nums">
                  {net} kg
                </span>
              </li>
              <li className="py-2.5 flex justify-between">
                <span className="text-ink-secondary">Price / KG</span>
                <span className="font-semibold text-ink tabular-nums">
                  {formatLKR(Number.isFinite(rate) ? rate : 0)}
                </span>
              </li>
              <li className="py-2.5 flex justify-between">
                <span className="text-ink-secondary">Stock effect</span>
                <span className="font-bold text-primary tabular-nums">
                  +{net} kg
                </span>
              </li>
            </ul>

            <div className="pt-2 border-t border-border">
              <div className="text-xs text-ink-secondary">Amount payable</div>
              <div className="text-2xl sm:text-[28px] font-bold text-ink tabular-nums mt-0.5">
                {formatLKR(amountPayable)}
              </div>
              <div className="text-xs text-ink-muted mt-1">
                {paymentMethod === "Cash"
                  ? "Cash outflow on confirmation"
                  : "Added to supplier payable balance"}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Recent Purchase Bills */}
      <Card>
        <CardHeader>
          <CardTitle>Recent purchase bills</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto border border-border rounded-xl">
            <table className="w-full text-xs">
              <thead className="bg-surface-muted text-ink-secondary">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">Bill No</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Supplier</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Material</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Net KG</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Rate/KG</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Total</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Payment</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Status</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {state.purchaseBills.map((bill) => {
                  const isCancelled = bill.status === "Cancelled";
                  return (
                    <tr key={bill.id} className="hover:bg-surface-muted/40">
                      <td className="px-4 py-2.5 font-semibold text-ink tabular-nums">
                        {bill.billNumber}
                      </td>
                      <td className="px-4 py-2.5 text-ink-secondary">
                        {bill.supplierName} ({bill.supplierCode})
                      </td>
                      <td className="px-4 py-2.5 text-ink">{bill.materialName}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-medium">
                        {bill.netWeightKg} kg
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-ink-secondary">
                        {formatLKR(bill.ratePerKg)}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-bold text-ink">
                        {formatLKR(bill.totalAmountLkr)}
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge
                          variant={bill.paymentMethod === "Cash" ? "primary" : "gold"}
                        >
                          {bill.paymentMethod}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge variant={isCancelled ? "danger" : "neutral"}>
                          {bill.status ?? "Completed"}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 text-right space-x-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            setReceiptTarget({
                              kind: "purchase",
                              bill,
                              isReprint: true,
                            })
                          }
                          className="inline-flex items-center gap-1 text-primary hover:text-primary-hover font-semibold cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Reprint</span>
                        </button>
                        {canVoidPurchase && !isCancelled && (
                          <button
                            type="button"
                            onClick={() => {
                              setVoidPurchase(bill);
                              setVoidReason("");
                              setVoidError("");
                            }}
                            className="inline-flex items-center gap-1 text-red-600 hover:text-red-700 font-semibold cursor-pointer"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            <span>Void</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <PurchasePricesModal
        open={pricesOpen}
        onClose={() => setPricesOpen(false)}
      />

      <ReceiptModal
        target={receiptTarget}
        autoPrint={Boolean(
          receiptTarget && !receiptTarget.isReprint && state.hardware.autoPrintReceipt
        )}
        onClose={() => {
          setReceiptTarget(null);
          focusKgInput();
        }}
      />

      <Modal
        open={Boolean(voidPurchase)}
        onClose={() => setVoidPurchase(null)}
        title={`Void / Cancel Purchase (${voidPurchase?.billNumber ?? ""})`}
        subtitle="Deducts raw stock (blocked if already milled) and reverses Cash or Credit supplier payable."
        size="sm"
      >
        <div className="space-y-4">
          <Input
            label="Mandatory cancellation reason"
            maxLength={140}
            value={voidReason}
            onChange={(e) => setVoidReason(e.target.value)}
            placeholder="e.g. Incorrect weight scale reading"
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
              disabled={voidSubmitting}
              onClick={() => setVoidPurchase(null)}
            >
              Cancel
            </Button>
            <Button
              variant="gold"
              size="md"
              disabled={voidSubmitting}
              onClick={handleConfirmVoidPurchase}
            >
              <Ban className="w-4 h-4" />
              <span>{voidSubmitting ? "Voiding..." : "Confirm void purchase"}</span>
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
