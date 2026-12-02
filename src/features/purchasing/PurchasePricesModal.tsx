import { useEffect, useState } from "react";
import { History } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { hasPermission } from "@/lib/rbac";
import { formatLKR } from "@/lib/utils";
import { useMillStore } from "@/store/millStore";
import type { MaterialId } from "@/types/system";

interface PurchasePricesModalProps {
  open: boolean;
  onClose: () => void;
}

export function PurchasePricesModal({
  open,
  onClose,
}: PurchasePricesModalProps) {
  const { state, updatePurchaseRate } = useMillStore();
  const [draftRates, setDraftRates] = useState<Record<MaterialId, string>>({
    "amu-pol": "115",
    "dc-coconut": "90",
    koppara: "125",
  });
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (open) {
      const next: Record<MaterialId, string> = {
        "amu-pol": "115",
        "dc-coconut": "90",
        koppara: "125",
      };
      for (const m of state.rawMaterials) {
        next[m.id] = String(m.currentRatePerKg);
      }
      setDraftRates(next);
      setMessage("");
      setError("");
    }
  }, [open, state.rawMaterials]);

  const handleSave = (materialId: MaterialId) => {
    setMessage("");
    setError("");
    const val = Number(draftRates[materialId]);
    const res = updatePurchaseRate(materialId, val);
    if (!res.ok) {
      setError(res.error ?? "Invalid rate.");
      return;
    }
    setMessage("Purchase rate updated. Historical bills retain original rates.");
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="20 · Purchase Prices"
      subtitle="Admin can adjust daily coconut buying rates per KG. Past bills remain unchanged."
      size="lg"
    >
      <div className="space-y-6">
        <div className="space-y-3">
          {state.rawMaterials.map((mat) => (
            <div
              key={mat.id}
              className="rounded-xl border border-border bg-surface-muted/50 p-4 flex flex-col sm:flex-row sm:items-end justify-between gap-4"
            >
              <div>
                <div className="text-sm font-bold text-ink">
                  {mat.name}{" "}
                  <span className="text-ink-muted font-normal">
                    ({mat.sinhalaName})
                  </span>
                </div>
                <div className="text-xs text-ink-secondary mt-0.5 tabular-nums">
                  Current rate: {formatLKR(mat.currentRatePerKg)} / KG
                </div>
              </div>

              <div className="flex items-end gap-2.5">
                <div className="w-36">
                  <Input
                    label="New rate / KG"
                    type="number"
                    min={1}
                    value={draftRates[mat.id]}
                    onChange={(e) =>
                      setDraftRates((prev) => ({
                        ...prev,
                        [mat.id]: e.target.value,
                      }))
                    }
                  />
                </div>
                <Button
                  variant="primary"
                  size="md"
                  disabled={!hasPermission(state.role, "purchase:edit-rates")}
                  onClick={() => handleSave(mat.id)}
                >
                  Update
                </Button>
              </div>
            </div>
          ))}
        </div>

        {!hasPermission(state.role, "purchase:edit-rates") && (
          <Badge variant="gold">
            Admin or Manager sign-in required to modify coconut purchase rates.
          </Badge>
        )}

        {error && (
          <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {error}
          </p>
        )}
        {message && (
          <p className="text-xs font-medium text-forest-900 bg-primary-soft border border-primary-border rounded-lg px-3 py-2">
            {message}
          </p>
        )}

        {/* Rate Change History */}
        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted flex items-center gap-1.5">
            <History className="w-3.5 h-3.5" />
            <span>Rate change history</span>
          </h3>
          <div className="border border-border rounded-xl overflow-hidden">
            <table className="w-full text-xs">
              <thead className="bg-surface-muted text-ink-secondary">
                <tr>
                  <th className="text-left px-3.5 py-2 font-semibold">Material</th>
                  <th className="text-right px-3.5 py-2 font-semibold">Old</th>
                  <th className="text-right px-3.5 py-2 font-semibold">New</th>
                  <th className="text-left px-3.5 py-2 font-semibold">By</th>
                  <th className="text-right px-3.5 py-2 font-semibold">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {state.purchaseRateHistory.map((h) => (
                  <tr key={h.id}>
                    <td className="px-3.5 py-2 font-medium text-ink">
                      {h.materialName}
                    </td>
                    <td className="px-3.5 py-2 text-right tabular-nums text-ink-muted">
                      {formatLKR(h.oldRate)}
                    </td>
                    <td className="px-3.5 py-2 text-right tabular-nums font-semibold text-primary">
                      {formatLKR(h.newRate)}
                    </td>
                    <td className="px-3.5 py-2 text-ink-secondary">{h.changedBy}</td>
                    <td className="px-3.5 py-2 text-right tabular-nums text-ink-muted">
                      {h.changedAt}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </Modal>
  );
}
