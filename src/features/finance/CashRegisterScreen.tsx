import { useEffect, useRef, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Calculator } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Input";
import { cn, createUniqueId, formatLKR } from "@/lib/utils";
import { useMillStore } from "@/store/millStore";

export function CashRegisterScreen() {
  const { state, cashBalanceLkr, addCashAdjustment } = useMillStore();
  const [type, setType] = useState<"inflow" | "outflow">("inflow");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [countedCash, setCountedCash] = useState(String(cashBalanceLkr));
  const [countedEdited, setCountedEdited] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const postingRef = useRef(false);

  useEffect(() => {
    if (!countedEdited) {
      setCountedCash(String(cashBalanceLkr));
    }
  }, [cashBalanceLkr, countedEdited]);

  const totalInflows = state.cashEntries
    .filter((c) => c.type === "inflow")
    .reduce((s, c) => s + c.amountLkr, 0);
  const totalOutflows = state.cashEntries
    .filter((c) => c.type === "outflow")
    .reduce((s, c) => s + c.amountLkr, 0);

  const countedNum = Number(countedCash) || 0;
  const variance = countedNum - cashBalanceLkr;

  const handleAdd = () => {
    if (postingRef.current || submitting) return;
    postingRef.current = true;
    setSubmitting(true);
    setError("");
    const res = addCashAdjustment({
      clientTxnId: createUniqueId("cash"),
      type,
      amountLkr: Number(amount) || 0,
      description,
    });
    postingRef.current = false;
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error ?? "Invalid entry.");
      return;
    }
    setAmount("");
    setDescription("");
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-ink leading-tight">
          Cash register
        </h1>
        <p className="text-xs sm:text-sm text-ink-secondary mt-1">
          Track cash drawer inflows, outflows, manual adjustments, and end-of-shift reconciliation.
        </p>
      </div>

      {/* 3 Cash Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="p-5">
          <div className="text-xs font-medium text-ink-secondary">
            Expected drawer balance
          </div>
          <div className="text-3xl font-bold text-ink tabular-nums mt-2">
            {formatLKR(cashBalanceLkr)}
          </div>
          <div className="text-xs text-ink-muted mt-1">
            Opening float + inflows − outflows
          </div>
        </Card>

        <Card className="p-5">
          <div className="text-xs font-medium text-ink-secondary flex items-center gap-1">
            <ArrowDownLeft className="w-3.5 h-3.5 text-primary" />
            <span>Total inflows</span>
          </div>
          <div className="text-2xl font-bold text-primary tabular-nums mt-2">
            {formatLKR(totalInflows)}
          </div>
          <div className="text-xs text-ink-muted mt-1">
            Float + cash sales + adjustments
          </div>
        </Card>

        <Card className="p-5">
          <div className="text-xs font-medium text-ink-secondary flex items-center gap-1">
            <ArrowUpRight className="w-3.5 h-3.5 text-gold" />
            <span>Total outflows</span>
          </div>
          <div className="text-2xl font-bold text-gold tabular-nums mt-2">
            {formatLKR(totalOutflows)}
          </div>
          <div className="text-xs text-ink-muted mt-1">
            Coconut cash purchases, expenses &amp; payouts
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Reconciliation + Manual Entry */}
        <div className="lg:col-span-4 space-y-5">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Calculator className="w-4 h-4 text-primary" />
                <span>Shift reconciliation</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3.5">
              <Input
                label="Physical counted cash (LKR)"
                type="number"
                value={countedCash}
                onChange={(e) => {
                  setCountedEdited(true);
                  setCountedCash(e.target.value);
                }}
              />
              <div
                className={cn(
                  "rounded-xl px-4 py-3 border flex items-center justify-between text-xs font-semibold",
                  variance === 0
                    ? "bg-primary-soft border-primary-border text-forest-900"
                    : "bg-gold-soft border-gold-border text-[#8F5F14]"
                )}
              >
                <span>Variance (Counted − Expected)</span>
                <span className="text-sm font-bold tabular-nums">
                  {variance === 0
                    ? "Balanced (Rs. 0)"
                    : `${variance > 0 ? "+" : ""}${formatLKR(variance)}`}
                </span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Manual cash movement</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3.5">
              <Select
                label="Movement type"
                value={type}
                onChange={(e) =>
                  setType(e.target.value as "inflow" | "outflow")
                }
              >
                <option value="inflow">Cash In (Deposit / Float)</option>
                <option value="outflow">Cash Out (Bank drop / Petty cash)</option>
              </Select>
              <Input
                label="Amount (LKR)"
                type="number"
                min="1"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
              <Input
                label="Reason / description"
                maxLength={120}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g. Evening bank deposit"
              />
              {error && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {error}
                </p>
              )}
              <Button
                variant="primary"
                size="md"
                className="w-full"
                disabled={submitting}
                onClick={handleAdd}
              >
                {submitting ? "Recording..." : "Record cash entry"}
              </Button>
            </CardContent>
          </Card>
        </div>

        {/* Right: Cash Register Ledger */}
        <Card className="lg:col-span-8">
          <CardHeader>
            <CardTitle>Cash register movements</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto border border-border rounded-xl">
              <table className="w-full text-xs">
                <thead className="bg-surface-muted text-ink-secondary">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">Time</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Source</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Description</th>
                    <th className="text-left px-4 py-2.5 font-semibold">User</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {state.cashEntries.map((entry) => (
                    <tr key={entry.id}>
                      <td className="px-4 py-2.5 text-ink-muted tabular-nums">
                        {entry.timestamp}
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge
                          variant={entry.type === "inflow" ? "primary" : "gold"}
                        >
                          {entry.source}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 text-ink">{entry.description}</td>
                      <td className="px-4 py-2.5 text-ink-secondary">
                        {entry.user}
                      </td>
                      <td
                        className={cn(
                          "px-4 py-2.5 text-right tabular-nums font-bold",
                          entry.type === "inflow"
                            ? "text-primary"
                            : "text-red-700"
                        )}
                      >
                        {entry.type === "inflow" ? "+" : "−"}{" "}
                        {formatLKR(entry.amountLkr)}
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
