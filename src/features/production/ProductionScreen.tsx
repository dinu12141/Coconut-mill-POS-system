import { useRef, useState } from "react";
import { Factory } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Input";
import { createUniqueId, formatLKR } from "@/lib/utils";
import { useMillStore } from "@/store/millStore";
import type { MaterialId } from "@/types/system";

export function ProductionScreen() {
  const { state, recordProductionBatch } = useMillStore();
  const [materialId, setMaterialId] = useState<MaterialId>("koppara");
  const [consumedKg, setConsumedKg] = useState("50");
  const [actualOilOutputL, setActualOilOutputL] = useState("31");
  const [byProductKg, setByProductKg] = useState("16");
  const [byProductName, setByProductName] = useState("Coconut Poonac");
  const [processingCostLkr, setProcessingCostLkr] = useState("1800");
  const [lossKg, setLossKg] = useState("3");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const postingRef = useRef(false);

  const selectedMat = state.rawMaterials.find((m) => m.id === materialId);
  const consumedNum = Number(consumedKg) || 0;
  const outputNum = Number(actualOilOutputL) || 0;
  const liveYield =
    consumedNum > 0 ? ((outputNum / consumedNum) * 100).toFixed(1) : "0.0";

  const handleRecord = () => {
    if (postingRef.current || submitting) return;
    postingRef.current = true;
    setSubmitting(true);
    setError("");
    setSuccess("");
    const res = recordProductionBatch({
      clientTxnId: createUniqueId("prod"),
      materialId,
      consumedKg: consumedNum,
      actualOilOutputL: outputNum,
      byProductKg: Number(byProductKg) || 0,
      byProductName,
      processingCostLkr: Number(processingCostLkr) || 0,
      lossKg: Number(lossKg) || 0,
    });
    postingRef.current = false;
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error ?? "Unable to record production batch.");
      return;
    }
    setSuccess(
      `Batch recorded: +${outputNum} L added to Bulk Oil (${liveYield}% actual yield).`
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] font-bold tracking-tight text-ink leading-tight">
          Oil production
        </h1>
        <p className="text-sm text-ink-secondary mt-1">
          Record raw materials consumed (KG), actual oil output (L), by-products, processing cost, and losses. Actual yield is never assumed fixed.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Factory className="w-4 h-4 text-primary" />
              <span>Record extraction batch</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <Select
              label="Raw material"
              value={materialId}
              onChange={(e) => setMaterialId(e.target.value as MaterialId)}
            >
              {state.rawMaterials.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} — {m.stockKg} kg available
                </option>
              ))}
            </Select>

            <div className="grid grid-cols-2 gap-3.5">
              <Input
                label="Consumed (KG)"
                type="number"
                min="1"
                max={selectedMat?.stockKg}
                value={consumedKg}
                onChange={(e) => setConsumedKg(e.target.value)}
              />
              <Input
                label="Actual oil output (L)"
                type="number"
                step="0.5"
                min="0.5"
                value={actualOilOutputL}
                onChange={(e) => setActualOilOutputL(e.target.value)}
              />
              <Input
                label="By-product (KG)"
                type="number"
                min="0"
                value={byProductKg}
                onChange={(e) => setByProductKg(e.target.value)}
              />
              <Input
                label="By-product name"
                maxLength={60}
                value={byProductName}
                onChange={(e) => setByProductName(e.target.value)}
              />
              <Input
                label="Processing cost (LKR)"
                type="number"
                min="0"
                value={processingCostLkr}
                onChange={(e) => setProcessingCostLkr(e.target.value)}
              />
              <Input
                label="Moisture / process loss (KG)"
                type="number"
                min="0"
                value={lossKg}
                onChange={(e) => setLossKg(e.target.value)}
              />
            </div>

            <div className="rounded-xl bg-primary-soft border border-primary-border px-4 py-3 flex items-center justify-between">
              <span className="text-xs font-semibold text-forest-900">
                Measured yield (L / KG)
              </span>
              <span className="text-lg font-bold text-forest-900 tabular-nums">
                {liveYield}%
              </span>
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
              onClick={handleRecord}
            >
              {submitting ? "Recording batch..." : "Record batch & add to bulk oil"}
            </Button>
          </CardContent>
        </Card>

        {/* Production Batches Table */}
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>Production batch history</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto border border-border rounded-xl">
              <table className="w-full text-xs">
                <thead className="bg-surface-muted text-ink-secondary">
                  <tr>
                    <th className="text-left px-3.5 py-2.5 font-semibold">Batch</th>
                    <th className="text-left px-3.5 py-2.5 font-semibold">Material</th>
                    <th className="text-right px-3.5 py-2.5 font-semibold">Consumed</th>
                    <th className="text-right px-3.5 py-2.5 font-semibold">Oil Output</th>
                    <th className="text-right px-3.5 py-2.5 font-semibold">Yield</th>
                    <th className="text-right px-3.5 py-2.5 font-semibold">By-product</th>
                    <th className="text-right px-3.5 py-2.5 font-semibold">Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {state.productionBatches.map((batch) => (
                    <tr key={batch.id}>
                      <td className="px-3.5 py-2.5 font-semibold text-ink">
                        <div>{batch.batchRef}</div>
                        <div className="text-[10px] text-ink-muted font-normal">
                          {batch.createdAt}
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5 text-ink">{batch.materialName}</td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums">
                        {batch.consumedKg} kg
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums font-bold text-primary">
                        +{batch.actualOilOutputL} L
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums">
                        <Badge variant="primary">{batch.yieldPercent}%</Badge>
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums text-ink-secondary">
                        {batch.byProductKg} kg
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums">
                        {formatLKR(batch.processingCostLkr)}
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
