import { useEffect, useRef, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { cn, createUniqueId } from "@/lib/utils";
import { useMillStore } from "@/store/millStore";

interface StockAdjustmentModalProps {
  open: boolean;
  onClose: () => void;
}

export function StockAdjustmentModal({
  open,
  onClose,
}: StockAdjustmentModalProps) {
  const { state, adjustOilStock } = useMillStore();
  const [entryType, setEntryType] = useState<"opening" | "correction">(
    "opening"
  );
  const [mode, setMode] = useState<"add" | "subtract">("add");
  const [amount, setAmount] = useState("10");
  const [reason, setReason] = useState("Bulk oil tank refill");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const postingRef = useRef(false);

  useEffect(() => {
    if (open) {
      setError("");
      setSubmitting(false);
      postingRef.current = false;
    }
  }, [open]);

  const handleEntryTypeChange = (nextType: "opening" | "correction") => {
    setEntryType(nextType);
    if (nextType === "opening") {
      setMode("add");
      setReason("Bulk oil tank refill");
    } else {
      setReason("Physical tank level correction");
    }
  };

  const handleApply = () => {
    if (postingRef.current || submitting) return;
    postingRef.current = true;
    setSubmitting(true);
    setError("");
    const num = Number(amount) || 0;
    const signed = mode === "add" ? num : -num;
    const formattedReason =
      entryType === "opening" && !reason.toLowerCase().includes("bulk") && !reason.toLowerCase().includes("opening")
        ? `Bulk oil update: ${reason.trim()}`
        : reason.trim();

    const res = adjustOilStock({
      clientTxnId: createUniqueId("adj"),
      target: "bulk",
      deltaAmount: signed,
      reason: formattedReason,
    });
    postingRef.current = false;
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error ?? "Adjustment failed.");
      return;
    }
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="22 · Bulk Oil Stock Update"
      subtitle="Add bulk oil liters or record a physical tank correction (audit logged)."
      size="md"
    >
      <div className="space-y-4">
        <div className="rounded-xl bg-primary-soft/60 border border-primary-border px-4 py-3 flex items-center justify-between text-xs">
          <span className="font-medium text-forest-900">Current bulk tank balance</span>
          <span className="text-base font-bold text-forest-900 tabular-nums">
            {state.bulkOilL.toFixed(2)} L
          </span>
        </div>

        {/* Entry Mode Selector */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {(
            [
              { id: "opening", label: "Add bulk oil (+)" },
              { id: "correction", label: "Tank correction (+ / −)" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleEntryTypeChange(opt.id)}
              className={cn(
                "py-2.5 px-3 rounded-xl border text-xs font-semibold transition-colors cursor-pointer",
                entryType === opt.id
                  ? "bg-forest-900 text-white border-forest-900"
                  : "bg-surface-muted text-ink-secondary border-border hover:bg-surface"
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
          <Select
            label="Adjustment direction"
            value={mode}
            disabled={entryType === "opening"}
            onChange={(e) => setMode(e.target.value as "add" | "subtract")}
          >
            <option value="add">Add (+) liters to bulk tank</option>
            <option value="subtract">Deduct (−) liters from bulk tank</option>
          </Select>

          <Input
            label="Quantity (Liters)"
            type="number"
            step="0.1"
            min="0.1"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>

        <Input
          label="Mandatory reason"
          maxLength={140}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Bulk oil tank refill, spill correction, physical dip"
        />

        <div className="text-xs text-ink-muted bg-surface-muted border border-border rounded-lg px-3 py-2 flex items-center justify-between">
          <span>
            User:{" "}
            <strong className="text-ink">{state.currentUserName}</strong> (
            {state.role})
          </span>
          <span>Auto-timestamped on save</span>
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
          <Button variant="primary" size="md" onClick={handleApply} disabled={submitting}>
            <SlidersHorizontal className="w-4 h-4" />
            <span>
              {entryType === "opening"
                ? "Add to bulk tank"
                : "Apply correction"}
            </span>
          </Button>
        </div>
      </div>
    </Modal>
  );
}
