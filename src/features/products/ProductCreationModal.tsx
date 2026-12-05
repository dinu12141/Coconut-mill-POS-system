import { useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Code128Barcode } from "@/components/pos/Code128Barcode";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { createUniqueId } from "@/lib/utils";
import { useMillStore } from "@/store/millStore";

interface ProductCreationModalProps {
  open: boolean;
  onClose: () => void;
}

export function ProductCreationModal({
  open,
  onClose,
}: ProductCreationModalProps) {
  const { createBottleProduct } = useMillStore();
  const [sizeLabel, setSizeLabel] = useState("1.5 L");
  const [litersInput, setLitersInput] = useState("1.5");
  const [priceInput, setPriceInput] = useState("1320");
  const [customBarcode, setCustomBarcode] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const postingRef = useRef(false);

  const liters = Number(litersInput) || 0;
  const autoCode = `20000000${String(Math.round(liters * 100)).padStart(4, "0")}`;
  const previewBarcode = customBarcode.trim() || autoCode;

  const handleCreate = () => {
    if (postingRef.current || submitting) return;
    postingRef.current = true;
    setSubmitting(true);
    setError("");
    const res = createBottleProduct({
      clientTxnId: createUniqueId("sku"),
      sizeLabel,
      litersPerBottle: liters,
      priceLkr: Number(priceInput) || 0,
      barcode: previewBarcode,
    });
    postingRef.current = false;
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error ?? "Unable to create product.");
      return;
    }
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="21 · Product Creation"
      subtitle="Add a new bottle size with auto-generated Code 128 internal barcode."
      size="md"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
          <Input
            label="Bottle size label"
            value={sizeLabel}
            onChange={(e) => setSizeLabel(e.target.value)}
            placeholder="e.g. 1.5 L or 350 ml"
          />
          <Input
            label="Volume deduction (Liters)"
            type="number"
            inputMode="decimal"
            step="0.05"
            min="0.05"
            value={litersInput}
            onChange={(e) => setLitersInput(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
          <Input
            label="Selling price (LKR)"
            type="number"
            inputMode="numeric"
            min="1"
            value={priceInput}
            onChange={(e) => setPriceInput(e.target.value)}
          />
          <Input
            label="Internal barcode (optional)"
            value={customBarcode}
            onChange={(e) => setCustomBarcode(e.target.value)}
            placeholder={autoCode}
          />
        </div>

        {/* Live Code 128 Preview */}
        <div className="rounded-xl border border-border bg-surface-muted p-4 space-y-2">
          <div className="text-xs font-semibold text-ink-secondary">
            Code 128 label preview ({sizeLabel || "New SKU"})
          </div>
          <div className="bg-white rounded-lg p-3 border border-border max-w-[260px] mx-auto">
            <Code128Barcode value={previewBarcode} height={40} />
          </div>
        </div>

        {error && (
          <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2.5 pt-2 border-t border-border">
          <Button variant="outline" size="md" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button variant="primary" size="md" onClick={handleCreate} disabled={submitting}>
            <Plus className="w-4 h-4" />
            <span>{submitting ? "Creating..." : "Create bottle SKU"}</span>
          </Button>
        </div>
      </div>
    </Modal>
  );
}
