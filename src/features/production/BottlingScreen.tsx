import { useRef, useState } from "react";
import { PackagePlus } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Input";
import { litersToMl, mlToLiters } from "@/lib/accounting";
import { createUniqueId, formatLiters } from "@/lib/utils";
import { useMillStore } from "@/store/millStore";

export function BottlingScreen() {
  const { state, totalPackedOilL, totalOilStockL, recordBottlingTransfer } =
    useMillStore();
  const [productId, setProductId] = useState(state.products[1]?.id ?? state.products[0]?.id ?? "");
  const [bottlesCount, setBottlesCount] = useState("40");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const postingRef = useRef(false);

  const selectedProduct = state.products.find((p) => p.id === productId);
  const countNum = Math.max(0, Math.trunc(Number(bottlesCount) || 0));
  const litersTransfer = selectedProduct
    ? mlToLiters(countNum * litersToMl(selectedProduct.litersPerBottle))
    : 0;

  const handleTransfer = () => {
    if (postingRef.current || submitting) return;
    postingRef.current = true;
    setSubmitting(true);
    setError("");
    setSuccess("");
    const res = recordBottlingTransfer({
      clientTxnId: createUniqueId("bot"),
      productId,
      bottlesCount: countNum,
    });
    postingRef.current = false;
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error ?? "Bottling transfer failed.");
      return;
    }
    setSuccess(
      `Bottled ${countNum} × ${selectedProduct?.sizeLabel}. Transferred ${litersTransfer.toFixed(2)} L from Bulk to Packed.`
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] font-bold tracking-tight text-ink leading-tight">
          Bottling transfer
        </h1>
        <p className="text-sm text-ink-secondary mt-1">
          Convert bulk oil liters into packaged bottle SKUs. Total oil stock remains unchanged during bottling.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <PackagePlus className="w-4 h-4 text-primary" />
              <span>New bottling run</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <Select
              label="Target bottle size"
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
            >
              {state.products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.sizeLabel} ({p.litersPerBottle} L/bottle) — {p.stockBottles} in stock
                </option>
              ))}
            </Select>

            <Input
              label="Number of bottles filled"
              type="number"
              min="1"
              value={bottlesCount}
              onChange={(e) => setBottlesCount(e.target.value)}
            />

            {/* Live Stock Movement Preview */}
            <div className="rounded-xl bg-surface-muted border border-border p-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-ink-secondary">Bulk oil after transfer</span>
                <span className="font-bold text-gold tabular-nums">
                  {formatLiters(state.bulkOilL)} →{" "}
                  {formatLiters(Math.max(0, state.bulkOilL - litersTransfer))}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-secondary">Packed oil after transfer</span>
                <span className="font-bold text-primary tabular-nums">
                  {formatLiters(totalPackedOilL)} →{" "}
                  {formatLiters(totalPackedOilL + litersTransfer)}
                </span>
              </div>
              <div className="flex justify-between pt-1.5 border-t border-border">
                <span className="font-semibold text-ink">Total oil stock</span>
                <span className="font-bold text-ink tabular-nums">
                  {formatLiters(totalOilStockL)} (Unchanged)
                </span>
              </div>
            </div>

            {error && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {error}
              </p>
            )}
            {success && (
              <p className="text-xs text-forest-900 bg-primary-soft border border-primary-border rounded-lg px-3 py-2">
                {success}
              </p>
            )}

            <Button
              variant="primary"
              size="pos"
              className="w-full"
              disabled={submitting}
              onClick={handleTransfer}
            >
              {submitting ? "Transferring..." : "Confirm bottling transfer"}
            </Button>
          </CardContent>
        </Card>

        {/* Bottling History */}
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>Recent bottling runs</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto border border-border rounded-xl">
              <table className="w-full text-xs">
                <thead className="bg-surface-muted text-ink-secondary">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">Date</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Bottle SKU</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Bottles</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Liters transferred</th>
                    <th className="text-left px-4 py-2.5 font-semibold">By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {state.bottlingRecords.map((rec) => (
                    <tr key={rec.id}>
                      <td className="px-4 py-2.5 text-ink-muted tabular-nums">
                        {rec.createdAt}
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-ink">
                        {rec.sizeLabel}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-bold text-primary">
                        +{rec.bottlesCount}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {formatLiters(rec.litersTransferred)}
                      </td>
                      <td className="px-4 py-2.5 text-ink-secondary">
                        {rec.createdBy}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
