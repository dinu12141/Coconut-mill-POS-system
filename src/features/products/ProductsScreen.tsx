import { useEffect, useState } from "react";
import { Check, History, Plus, Printer } from "lucide-react";
import { Code128Barcode } from "@/components/pos/Code128Barcode";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { triggerIsolatedPrint } from "@/lib/escpos";
import { litersToMl } from "@/lib/accounting";
import { cn, formatLiters, formatLKR } from "@/lib/utils";
import { useMillStore } from "@/store/millStore";
import type { BottleProduct } from "@/types/system";
import { ProductCreationModal } from "./ProductCreationModal";

interface ProductsScreenProps {
  initialShowCreate?: boolean;
}

export function ProductsScreen({
  initialShowCreate = false,
}: ProductsScreenProps) {
  const { state, updateProductPrice } = useMillStore();
  const [draftPrices, setDraftPrices] = useState<Record<string, string>>({});
  const [createOpen, setCreateOpen] = useState(initialShowCreate);
  const [labelProduct, setLabelProduct] = useState<BottleProduct | null>(null);
  const [labelCopies, setLabelCopies] = useState<number>(1);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    setCreateOpen(initialShowCreate);
  }, [initialShowCreate]);

  useEffect(() => {
    const map: Record<string, string> = {};
    for (const p of state.products) {
      map[p.id] = String(p.priceLkr);
    }
    setDraftPrices(map);
  }, [state.products]);

  const handleSavePrice = (productId: string) => {
    setError("");
    setFeedback("");
    const val = Number(draftPrices[productId]);
    const res = updateProductPrice(productId, val);
    if (!res.ok) {
      setError(res.error ?? "Invalid selling price.");
      return;
    }
    setFeedback("Bottle selling price updated and logged to Price History.");
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-ink leading-tight">
            Products &amp; prices
          </h1>
          <p className="text-xs sm:text-sm text-ink-secondary mt-1">
            Manage bottle sizes, Code 128 internal barcodes, and LKR selling prices.
          </p>
        </div>

        <Button
          variant="primary"
          size="md"
          onClick={() => setCreateOpen(true)}
        >
          <Plus className="w-4 h-4" />
          <span>New bottle size</span>
        </Button>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-2.5 text-xs font-medium text-red-700">
          {error}
        </div>
      )}

      {feedback && (
        <div className="rounded-lg bg-primary-soft border border-primary-border px-4 py-2.5 text-xs font-medium text-forest-900">
          {feedback}
        </div>
      )}

      {/* Bottle SKUs Table */}
      <Card>
        <CardHeader>
          <CardTitle>Bottle SKUs &amp; internal barcodes</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto border border-border rounded-xl">
            <table className="w-full text-sm">
              <thead className="bg-surface-muted text-xs text-ink-secondary">
                <tr>
                  <th className="text-left px-4 py-3 font-semibold">Bottle size</th>
                  <th className="text-left px-4 py-3 font-semibold">Code 128 barcode</th>
                  <th className="text-right px-4 py-3 font-semibold">Deduction</th>
                  <th className="text-right px-4 py-3 font-semibold">From bulk tank</th>
                  <th className="text-right px-4 py-3 font-semibold">Selling price (LKR)</th>
                  <th className="text-right px-4 py-3 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {state.products.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3 font-bold text-ink">{p.sizeLabel}</td>
                    <td className="px-4 py-3 font-mono text-xs text-ink-secondary">
                      {p.barcode}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-xs text-ink-secondary">
                      {formatLiters(p.litersPerBottle)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {(() => {
                        const fills = Math.floor(
                          litersToMl(state.bulkOilL) /
                            Math.max(1, litersToMl(p.litersPerBottle))
                        );
                        return (
                          <Badge variant={fills <= 3 ? "gold" : "neutral"}>
                            ~{fills} fills
                          </Badge>
                        );
                      })()}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <input
                        type="number"
                        min="1"
                        value={draftPrices[p.id] ?? String(p.priceLkr)}
                        onChange={(e) =>
                          setDraftPrices((prev) => ({
                            ...prev,
                            [p.id]: e.target.value,
                          }))
                        }
                        className="w-28 h-8 px-2.5 text-right rounded-lg border border-border bg-surface text-sm font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/30"
                      />
                    </td>
                    <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={Number(draftPrices[p.id]) === p.priceLkr}
                        onClick={() => handleSavePrice(p.id)}
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Save</span>
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={!state.hardware.labelPrinterEnabled}
                        title={
                          state.hardware.labelPrinterEnabled
                            ? "Print Code 128 bottle sticker"
                            : "Enable Barcode label printer in Settings"
                        }
                        onClick={() => {
                          setLabelCopies(1);
                          setLabelProduct(p);
                        }}
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Label</span>
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Price History */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <History className="w-4 h-4 text-primary" />
            <span>Price change history</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto border border-border rounded-xl">
            <table className="w-full text-xs">
              <thead className="bg-surface-muted text-ink-secondary">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">Date</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Bottle SKU</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Old price</th>
                  <th className="text-right px-4 py-2.5 font-semibold">New price</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Changed by</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {state.priceHistory.map((h) => (
                  <tr key={h.id}>
                    <td className="px-4 py-2.5 text-ink-muted tabular-nums">
                      {h.changedAt}
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-ink">
                      {h.sizeLabel}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-ink-muted">
                      {formatLKR(h.oldPrice)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums font-bold text-primary">
                      {formatLKR(h.newPrice)}
                    </td>
                    <td className="px-4 py-2.5 text-ink-secondary">{h.changedBy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <ProductCreationModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
      />

      {/* Barcode Label Print Preview Modal */}
      <Modal
        open={Boolean(labelProduct)}
        onClose={() => setLabelProduct(null)}
        title={`Barcode sticker · ${labelProduct?.sizeLabel ?? ""}`}
        subtitle="Optional Barcode Label Printer preview (Code 128)."
        size="md"
      >
        {labelProduct && (
          <div className="space-y-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-ink-secondary">
                Sticker copies to print
              </span>
              <div className="inline-flex rounded-lg bg-surface-muted border border-border p-0.5 gap-0.5">
                {[1, 4, 8, 12].map((count) => (
                  <button
                    key={count}
                    type="button"
                    onClick={() => setLabelCopies(count)}
                    className={cn(
                      "px-2.5 py-1 rounded-md font-semibold cursor-pointer",
                      labelCopies === count
                        ? "bg-forest-900 text-white"
                        : "text-ink-secondary hover:text-ink"
                    )}
                  >
                    {count}×
                  </button>
                ))}
              </div>
            </div>

            <div className="print-label-area grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-[340px] overflow-y-auto p-1">
              {Array.from({ length: labelCopies }).map((_, idx) => (
                <div
                  key={idx}
                  className="border border-dashed border-border rounded-xl p-3 bg-white text-center space-y-1.5"
                >
                  <div className="text-[10px] font-bold uppercase tracking-wider text-forest-900">
                    {state.hardware.shopName}
                  </div>
                  <div className="text-xs font-bold text-ink">
                    Pure Coconut Oil · {labelProduct.sizeLabel}
                  </div>
                  <div className="text-sm font-bold text-primary tabular-nums">
                    {formatLKR(labelProduct.priceLkr)}
                  </div>
                  <Code128Barcode value={labelProduct.barcode} height={36} />
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                size="md"
                onClick={() => setLabelProduct(null)}
              >
                Close
              </Button>
              <Button
                variant="primary"
                size="md"
                onClick={() => triggerIsolatedPrint("label")}
              >
                <Printer className="w-4 h-4" />
                <span>Print {labelCopies} sticker{labelCopies > 1 ? "s" : ""}</span>
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
