import { useEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { createUniqueId, formatLKR } from "@/lib/utils";
import { useMillStore } from "@/store/millStore";
import type { SaleBill } from "@/types/system";

interface ReturnsModalProps {
  bill: SaleBill | null;
  onClose: () => void;
}

export function ReturnsModal({ bill, onClose }: ReturnsModalProps) {
  const { processSaleReturn } = useMillStore();
  const returnableLines = bill
    ? bill.items.filter((i) => i.qty - i.returnedQty > 0)
    : [];

  const [productId, setProductId] = useState("");
  const [qty, setQty] = useState("1");
  const [refundMethod, setRefundMethod] = useState<"Cash" | "Store Credit">("Cash");
  const [reason, setReason] = useState("Customer bottle return");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const postingRef = useRef(false);

  useEffect(() => {
    if (bill && returnableLines.length > 0) {
      setProductId(returnableLines[0].productId);
      setQty("1");
      setError("");
      setSubmitting(false);
      postingRef.current = false;
    }
  }, [bill]);

  if (!bill) return null;

  const selectedLine = bill.items.find((i) => i.productId === productId);
  const maxQty = selectedLine
    ? selectedLine.qty - selectedLine.returnedQty
    : 0;
  const qtyNum = Math.max(0, Math.trunc(Number(qty) || 0));
  const refundLkr = selectedLine ? qtyNum * selectedLine.unitPriceLkr : 0;

  const handleSubmit = () => {
    if (!selectedLine || postingRef.current || submitting) return;
    postingRef.current = true;
    setSubmitting(true);
    const res = processSaleReturn({
      clientTxnId: createUniqueId(`ret-${bill.id}`),
      saleId: bill.id,
      productId: selectedLine.productId,
      qtyToReturn: qtyNum,
      refundMethod,
      reason,
    });
    if (!res.ok) {
      setError(res.error ?? "Unable to process return.");
      postingRef.current = false;
      setSubmitting(false);
      return;
    }
    postingRef.current = false;
    setSubmitting(false);
    onClose();
  };

  return (
    <Modal
      open={Boolean(bill)}
      onClose={onClose}
      title={`23 · Returns & Refunds (${bill.billNumber})`}
      subtitle="Controlled bottle return restores packaged stock and logs audit trail."
      size="md"
    >
      {returnableLines.length === 0 ? (
        <p className="text-sm text-ink-secondary">
          All bottles on {bill.billNumber} have already been returned.
        </p>
      ) : (
        <div className="space-y-4">
          <Select
            label="Bottle item to return"
            value={productId}
            onChange={(e) => setProductId(e.target.value)}
          >
            {returnableLines.map((line) => (
              <option key={line.productId} value={line.productId}>
                {line.sizeLabel} — sold {line.qty}, remaining returnable{" "}
                {line.qty - line.returnedQty} ({formatLKR(line.unitPriceLkr)} each)
              </option>
            ))}
          </Select>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
            <Input
              label={`Quantity to return (max ${maxQty})`}
              type="number"
              min={1}
              max={maxQty}
              value={qty}
              onChange={(e) => setQty(e.target.value)}
            />
            <Select
              label="Refund method"
              value={refundMethod}
              onChange={(e) =>
                setRefundMethod(e.target.value as "Cash" | "Store Credit")
              }
            >
              <option value="Cash">Cash (deducts cash register)</option>
              <option value="Store Credit">Store Credit</option>
            </Select>
          </div>

          <Input
            label="Return reason"
            maxLength={140}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Damaged cap, wrong size, etc."
          />

          <div className="rounded-xl bg-surface-muted border border-border px-4 py-3 flex items-center justify-between">
            <span className="text-xs font-medium text-ink-secondary">
              Refund total ({qtyNum} bottles)
            </span>
            <span className="text-lg font-bold text-ink tabular-nums">
              {formatLKR(refundLkr)}
            </span>
          </div>

          {error && (
            <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2.5 pt-2 border-t border-border">
            <Button variant="outline" size="md" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button variant="gold" size="md" onClick={handleSubmit} disabled={submitting}>
              <RotateCcw className="w-4 h-4" />
              <span>{submitting ? "Processing..." : "Process return"}</span>
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
