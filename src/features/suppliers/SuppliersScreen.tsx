import { useRef, useState } from "react";
import { Plus, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { createUniqueId, formatLKR } from "@/lib/utils";
import { useMillStore } from "@/store/millStore";
import type { Supplier } from "@/types/system";

export function SuppliersScreen() {
  const { state, addSupplier, settleSupplierPayable } = useMillStore();
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [village, setVillage] = useState("");
  const [formError, setFormError] = useState("");

  const [paySupplier, setPaySupplier] = useState<Supplier | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payError, setPayError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const postingRef = useRef(false);

  const totalPayables = state.suppliers.reduce(
    (sum, s) => sum + s.payableBalanceLkr,
    0
  );

  const handleAddSupplier = () => {
    if (postingRef.current || submitting) return;
    postingRef.current = true;
    setSubmitting(true);
    const res = addSupplier({
      clientTxnId: createUniqueId("sup"),
      name,
      phone,
      village,
    });
    postingRef.current = false;
    setSubmitting(false);
    if (!res.ok) {
      setFormError(res.error ?? "Invalid supplier details.");
      return;
    }
    setName("");
    setPhone("");
    setVillage("");
    setFormError("");
    setAddOpen(false);
  };

  const handleSettle = () => {
    if (!paySupplier || postingRef.current || submitting) return;
    postingRef.current = true;
    setSubmitting(true);
    const res = settleSupplierPayable({
      clientTxnId: createUniqueId(`settle-${paySupplier.id}`),
      supplierId: paySupplier.id,
      amountLkr: Number(payAmount) || 0,
    });
    postingRef.current = false;
    setSubmitting(false);
    if (!res.ok) {
      setPayError(res.error ?? "Invalid amount.");
      return;
    }
    setPaySupplier(null);
    setPayError("");
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-ink leading-tight">
            Suppliers
          </h1>
          <p className="text-xs sm:text-sm text-ink-secondary mt-1">
            Coconut suppliers and credit payable balances. Total payable:{" "}
            <span className="font-semibold text-ink tabular-nums">
              {formatLKR(totalPayables)}
            </span>
          </p>
        </div>

        <Button variant="primary" size="md" onClick={() => setAddOpen(true)}>
          <Plus className="w-4 h-4" />
          <span>Add supplier</span>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Supplier directory</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto border border-border rounded-xl">
            <table className="w-full text-sm">
              <thead className="bg-surface-muted text-xs text-ink-secondary">
                <tr>
                  <th className="text-left px-4 py-3 font-semibold">Code</th>
                  <th className="text-left px-4 py-3 font-semibold">Name</th>
                  <th className="text-left px-4 py-3 font-semibold">Village</th>
                  <th className="text-left px-4 py-3 font-semibold">Phone</th>
                  <th className="text-right px-4 py-3 font-semibold">
                    Payable balance
                  </th>
                  <th className="text-right px-4 py-3 font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {state.suppliers.map((sup) => (
                  <tr key={sup.id} className="hover:bg-surface-muted/40">
                    <td className="px-4 py-3 font-mono text-xs text-ink-muted">
                      {sup.code}
                    </td>
                    <td className="px-4 py-3 font-semibold text-ink">
                      {sup.name}
                    </td>
                    <td className="px-4 py-3 text-ink-secondary">{sup.village}</td>
                    <td className="px-4 py-3 text-ink-secondary tabular-nums">
                      {sup.phone}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {sup.payableBalanceLkr > 0 ? (
                        <Badge variant="gold">
                          {formatLKR(sup.payableBalanceLkr)}
                        </Badge>
                      ) : (
                        <span className="text-xs text-ink-muted">Settled</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {sup.payableBalanceLkr > 0 && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setPaySupplier(sup);
                            setPayAmount(String(sup.payableBalanceLkr));
                            setPayError("");
                          }}
                        >
                          <Wallet className="w-3.5 h-3.5" />
                          <span>Settle payment</span>
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Add Supplier Modal */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add coconut supplier"
        size="sm"
      >
        <div className="space-y-4">
          <Input
            label="Supplier name"
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Wijesinghe Estates"
          />
          <Input
            label="Phone number"
            maxLength={20}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="077 000 0000"
          />
          <Input
            label="Village / Area"
            maxLength={60}
            value={village}
            onChange={(e) => setVillage(e.target.value)}
            placeholder="Kurunegala"
          />
          {formError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {formError}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="md" onClick={() => setAddOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button variant="primary" size="md" onClick={handleAddSupplier} disabled={submitting}>
              {submitting ? "Saving..." : "Save supplier"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Settle Payable Modal */}
      <Modal
        open={Boolean(paySupplier)}
        onClose={() => setPaySupplier(null)}
        title={`Pay supplier · ${paySupplier?.name ?? ""}`}
        subtitle="Cash payout reduces supplier payable balance and logs to Cash Register."
        size="sm"
      >
        <div className="space-y-4">
          <Input
            label="Payment amount (LKR)"
            type="number"
            min={1}
            max={paySupplier?.payableBalanceLkr ?? 0}
            value={payAmount}
            onChange={(e) => setPayAmount(e.target.value)}
          />
          {payError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {payError}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              size="md"
              disabled={submitting}
              onClick={() => setPaySupplier(null)}
            >
              Cancel
            </Button>
            <Button variant="primary" size="md" onClick={handleSettle} disabled={submitting}>
              {submitting ? "Processing..." : "Confirm payment"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
