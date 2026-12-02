import { useCallback, useEffect, useRef, useState } from "react";
import { Banknote, CheckCircle2, CreditCard, Landmark } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { litersToMl, roundCurrencyLkr } from "@/lib/accounting";
import { cn, formatLiters, formatLKR } from "@/lib/utils";
import { useMillStore } from "@/store/millStore";
import type { SaleBill } from "@/types/system";

interface CheckoutModalProps {
  open: boolean;
  onClose: () => void;
  clientTxnId: string;
  items: Array<{
    productId: string;
    sizeLabel: string;
    qty: number;
    unitPriceLkr: number;
    litersPerBottle: number;
  }>;
  customerLabel: string;
  onCompleted: (bill: SaleBill) => void;
}

export function CheckoutModal({
  open,
  onClose,
  clientTxnId,
  items,
  customerLabel: initialCustomer,
  onCompleted,
}: CheckoutModalProps) {
  const { completeSale } = useMillStore();
  const [customerLabel, setCustomerLabel] = useState(initialCustomer);
  const [paymentMethod, setPaymentMethod] = useState<"Cash" | "Card" | "Bank Transfer">("Cash");
  const [discountInput, setDiscountInput] = useState("0");
  const [tenderedInput, setTenderedInput] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const postingRef = useRef(false);

  const subtotalLkr = items.reduce(
    (s, i) => s + i.qty * roundCurrencyLkr(i.unitPriceLkr),
    0
  );
  const rawDiscount = Number(discountInput);
  const discountLkr =
    Number.isFinite(rawDiscount) && rawDiscount > 0
      ? Math.min(subtotalLkr, roundCurrencyLkr(rawDiscount))
      : 0;
  const totalPayable = Math.max(0, subtotalLkr - discountLkr);
  const totalBottles = items.reduce((s, i) => s + i.qty, 0);
  const totalLiters = Number(
    (items.reduce((s, i) => s + i.qty * litersToMl(i.litersPerBottle), 0) / 1000).toFixed(2)
  );

  useEffect(() => {
    if (open) {
      setCustomerLabel(initialCustomer || "Walk-in");
      setDiscountInput("0");
      setTenderedInput(String(subtotalLkr));
      setError("");
      setSubmitting(false);
      postingRef.current = false;
    }
  }, [open, initialCustomer, subtotalLkr]);

  useEffect(() => {
    if (open && paymentMethod === "Cash") {
      setTenderedInput(String(totalPayable));
    }
  }, [totalPayable, open, paymentMethod]);

  const tenderedNum = Number(tenderedInput) || 0;
  const changeDue = paymentMethod === "Cash" ? Math.max(0, tenderedNum - totalPayable) : 0;

  const quickCashNotes = [
    totalPayable,
    Math.ceil(totalPayable / 500) * 500,
    Math.ceil(totalPayable / 1000) * 1000,
    5000,
  ].filter((v, idx, arr) => v >= totalPayable && arr.indexOf(v) === idx);

  const handleConfirm = useCallback(() => {
    if (postingRef.current || submitting) return; // Synchronous + state single-post idempotency guard
    if (!Number.isFinite(rawDiscount) || rawDiscount < 0 || rawDiscount > subtotalLkr) {
      setError(`Discount must be between Rs. 0 and Rs. ${subtotalLkr.toLocaleString()}.`);
      return;
    }
    postingRef.current = true;
    setSubmitting(true);
    setError("");

    const result = completeSale({
      clientTxnId,
      items: items.map((i) => ({ productId: i.productId, qty: i.qty })),
      customerLabel,
      paymentMethod,
      discountLkr,
      tenderedLkr: paymentMethod === "Cash" ? tenderedNum : totalPayable,
    });

    if (!result.ok || !result.data) {
      setError(result.error ?? "Unable to complete sale.");
      setSubmitting(false);
      postingRef.current = false;
      return;
    }

    onCompleted(result.data);
  }, [
    submitting,
    rawDiscount,
    subtotalLkr,
    completeSale,
    clientTxnId,
    items,
    customerLabel,
    paymentMethod,
    discountLkr,
    tenderedNum,
    totalPayable,
    onCompleted,
  ]);

  useEffect(() => {
    if (!open) return;
    let armed = false;
    const armTimer = window.setTimeout(() => {
      armed = true;
    }, 90);
    const onKeyDown = (e: KeyboardEvent) => {
      if (!armed || e.repeat) return;
      if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        handleConfirm();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(armTimer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, handleConfirm]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="18 · Checkout & Payment"
      subtitle="Stock deducts only when payment is confirmed."
      size="md"
    >
      <div className="space-y-5">
        {/* Order Summary */}
        <div className="rounded-xl bg-surface-muted border border-border p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-ink-secondary">
            <span>
              {totalBottles} bottles · {formatLiters(totalLiters)}
            </span>
            <span>{items.length} line items</span>
          </div>
          {discountLkr > 0 && (
            <div className="flex items-center justify-between text-xs text-ink-secondary">
              <span>Subtotal − Discount</span>
              <span className="tabular-nums">
                {formatLKR(subtotalLkr)} − {formatLKR(discountLkr)}
              </span>
            </div>
          )}
          <div className="flex items-baseline justify-between pt-1 border-t border-border/70">
            <span className="text-sm font-semibold text-ink">Total payable</span>
            <span className="text-2xl font-bold text-ink tabular-nums">
              {formatLKR(totalPayable)}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <Input
            label="Customer name / reference"
            maxLength={60}
            value={customerLabel}
            onChange={(e) => setCustomerLabel(e.target.value)}
            placeholder="Walk-in"
          />
          <Input
            label="Bill discount (LKR)"
            type="number"
            min={0}
            max={subtotalLkr}
            value={discountInput}
            onChange={(e) => setDiscountInput(e.target.value)}
          />
        </div>

        {/* Payment Method */}
        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-ink-secondary">
            Payment method
          </span>
          <div className="grid grid-cols-3 gap-2.5">
            {(
              [
                { id: "Cash", icon: Banknote },
                { id: "Card", icon: CreditCard },
                { id: "Bank Transfer", icon: Landmark },
              ] as const
            ).map(({ id, icon: Icon }) => {
              const active = paymentMethod === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPaymentMethod(id)}
                  className={cn(
                    "py-3 px-3 rounded-xl border text-xs font-semibold flex flex-col items-center gap-1.5 transition-colors cursor-pointer",
                    active
                      ? "bg-forest-900 text-white border-forest-900"
                      : "bg-surface text-ink-secondary border-border hover:bg-surface-muted"
                  )}
                >
                  <Icon className="w-4 h-4" />
                  <span>{id}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Cash Tendered */}
        {paymentMethod === "Cash" && (
          <div className="space-y-3">
            <Input
              label="Cash tendered (LKR)"
              type="number"
              min={totalPayable}
              value={tenderedInput}
              onChange={(e) => setTenderedInput(e.target.value)}
            />

            <div className="flex flex-wrap gap-2">
              {quickCashNotes.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setTenderedInput(String(amt))}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-primary-soft text-forest-900 border border-primary-border hover:bg-[#d7e6db] cursor-pointer tabular-nums"
                >
                  {formatLKR(amt)}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between rounded-xl bg-gold-soft border border-gold-border px-4 py-3">
              <span className="text-xs font-semibold text-[#8F5F14]">
                Change due to customer
              </span>
              <span className="text-lg font-bold text-ink tabular-nums">
                {formatLKR(changeDue)}
              </span>
            </div>
          </div>
        )}

        {error && (
          <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-3 pt-2 border-t border-border">
          <Button variant="outline" size="lg" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="pos"
            onClick={handleConfirm}
            disabled={submitting}
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>Confirm &amp; print receipt (Enter)</span>
          </Button>
        </div>
      </div>
    </Modal>
  );
}
