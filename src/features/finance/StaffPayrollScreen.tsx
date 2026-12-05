import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Users } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { cn, createUniqueId, formatLKR } from "@/lib/utils";
import { useMillStore } from "@/store/millStore";
import type { PayrollRecord } from "@/types/system";

const PAYROLL_KINDS: Array<{ value: PayrollRecord["kind"]; label: string }> = [
  { value: "Monthly Salary", label: "Monthly Salary" },
  { value: "Daily Wage", label: "Daily Wage" },
  { value: "Overtime", label: "Overtime" },
  { value: "Allowance", label: "Allowance" },
  { value: "Advance", label: "Salary Advance" },
  { value: "Salary Payment", label: "Salary Payment" },
];

export function StaffPayrollScreen() {
  const { state, addStaffMember, recordPayroll } = useMillStore();
  const [staffId, setStaffId] = useState(state.staff[0]?.id ?? "");
  const [kind, setKind] = useState<PayrollRecord["kind"]>("Monthly Salary");
  const [amount, setAmount] = useState(
    String(state.staff[0]?.baseRateLkr ?? 45000)
  );
  const [settleAdvance, setSettleAdvance] = useState(true);
  const [customSettle, setCustomSettle] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const [filterStaffId, setFilterStaffId] = useState<string>("all");
  const [filterKind, setFilterKind] = useState<string>("all");

  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newRole, setNewRole] = useState("Mill Worker");
  const [newPayType, setNewPayType] = useState<"Monthly" | "Daily">("Daily");
  const [newRate, setNewRate] = useState("2500");
  const [submitting, setSubmitting] = useState(false);
  const postingRef = useRef(false);

  const selectedStaff = state.staff.find((s) => s.id === staffId);
  const grossNum = Number(amount) || 0;
  const maxSettle =
    kind !== "Advance" && selectedStaff
      ? Math.min(selectedStaff.advanceBalanceLkr, grossNum)
      : 0;

  useEffect(() => {
    setCustomSettle(String(maxSettle));
  }, [staffId, kind, maxSettle]);

  const handleStaffChange = (nextStaffId: string) => {
    setStaffId(nextStaffId);
    const member = state.staff.find((s) => s.id === nextStaffId);
    if (
      member &&
      (kind === "Monthly Salary" ||
        kind === "Daily Wage" ||
        kind === "Salary Payment")
    ) {
      setAmount(String(member.baseRateLkr));
    }
  };

  const handleKindChange = (nextKind: PayrollRecord["kind"]) => {
    setKind(nextKind);
    if (
      selectedStaff &&
      (nextKind === "Monthly Salary" ||
        nextKind === "Daily Wage" ||
        nextKind === "Salary Payment")
    ) {
      setAmount(String(selectedStaff.baseRateLkr));
    }
  };

  const parsedSettle = Math.max(
    0,
    Math.min(maxSettle, Number(customSettle) || 0)
  );
  const previewDeduct =
    kind !== "Advance" && settleAdvance ? parsedSettle : 0;
  const previewNet = Math.max(0, grossNum - previewDeduct);

  const summary = useMemo(() => {
    const grossToPnl = state.payrollRecords
      .filter((r) => r.kind !== "Advance")
      .reduce((s, r) => s + r.grossAmountLkr, 0);
    const advancesSettled = state.payrollRecords.reduce(
      (s, r) => s + r.advanceDeductedLkr,
      0
    );
    const netCashPaid = state.payrollRecords.reduce(
      (s, r) => s + r.netPaidLkr,
      0
    );
    const pendingAdvances = state.staff.reduce(
      (s, m) => s + m.advanceBalanceLkr,
      0
    );
    return { grossToPnl, advancesSettled, netCashPaid, pendingAdvances };
  }, [state.payrollRecords, state.staff]);

  const filteredRecords = useMemo(() => {
    return state.payrollRecords.filter((rec) => {
      if (filterStaffId !== "all" && rec.staffId !== filterStaffId) {
        return false;
      }
      if (filterKind !== "all" && rec.kind !== filterKind) {
        return false;
      }
      return true;
    });
  }, [state.payrollRecords, filterStaffId, filterKind]);

  const handleRecordPayroll = () => {
    if (postingRef.current || submitting) return;
    postingRef.current = true;
    setSubmitting(true);
    setError("");
    const res = recordPayroll({
      clientTxnId: createUniqueId("pay"),
      staffId,
      kind,
      grossAmountLkr: grossNum,
      settleAdvance,
      advanceSettleAmountLkr: parsedSettle,
      note,
    });
    postingRef.current = false;
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error ?? "Unable to record payroll.");
      return;
    }
    setNote("");
  };

  const handleAddStaff = () => {
    if (postingRef.current || submitting) return;
    postingRef.current = true;
    setSubmitting(true);
    const res = addStaffMember({
      clientTxnId: createUniqueId("stf"),
      name: newName,
      roleTitle: newRole,
      payType: newPayType,
      baseRateLkr: Number(newRate) || 0,
    });
    postingRef.current = false;
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error ?? "Unable to add staff member.");
      return;
    }
    setNewName("");
    setAddOpen(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-ink leading-tight">
            Staff &amp; payroll
          </h1>
          <p className="text-xs sm:text-sm text-ink-secondary mt-1">
            Record monthly salary, daily wages, overtime, allowances, salary advances, and salary payments separately. Gross salary goes to P&amp;L; advances deduct on settlement.
          </p>
        </div>

        <Button variant="outline" size="md" onClick={() => setAddOpen(true)}>
          <Plus className="w-4 h-4" />
          <span>Add staff member</span>
        </Button>
      </div>

      {/* Payroll P&L vs Advance Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="p-4">
          <div className="text-xs text-ink-secondary">
            Gross salary expense (→ Monthly P&amp;L)
          </div>
          <div className="text-2xl font-bold text-ink tabular-nums mt-1">
            {formatLKR(summary.grossToPnl)}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-ink-secondary">
            Advances settled / Outstanding
          </div>
          <div className="text-2xl font-bold text-gold tabular-nums mt-1">
            {formatLKR(summary.advancesSettled)}{" "}
            <span className="text-xs font-normal text-ink-muted">
              ({formatLKR(summary.pendingAdvances)} due)
            </span>
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-ink-secondary">
            Net cash paid (→ Cash Register)
          </div>
          <div className="text-2xl font-bold text-primary tabular-nums mt-1">
            {formatLKR(summary.netCashPaid)}
          </div>
        </Card>
      </div>

      {/* Staff Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {state.staff.map((member) => {
          const isSelected = member.id === staffId;
          return (
            <button
              key={member.id}
              type="button"
              onClick={() => handleStaffChange(member.id)}
              className={cn(
                "text-left rounded-xl border p-5 space-y-2.5 transition-colors cursor-pointer bg-surface",
                isSelected
                  ? "border-primary ring-2 ring-primary/15"
                  : "border-border hover:bg-surface-muted/40"
              )}
            >
              <div className="flex items-start justify-between">
                <div>
                  <div className="text-base font-bold text-ink">{member.name}</div>
                  <div className="text-xs text-ink-muted">{member.roleTitle}</div>
                </div>
                <Badge variant={isSelected ? "primary" : "neutral"}>
                  {member.payType}
                </Badge>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-border text-xs">
                <span className="text-ink-secondary">Base rate</span>
                <span className="font-bold text-ink tabular-nums">
                  {formatLKR(member.baseRateLkr)}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-ink-secondary">Outstanding advance</span>
                <span className="font-bold text-gold tabular-nums">
                  {formatLKR(member.advanceBalanceLkr)}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Record Payroll + History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="w-4 h-4 text-primary" />
              <span>Record salary / advance</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <Select
              label="Staff member"
              value={staffId}
              onChange={(e) => handleStaffChange(e.target.value)}
            >
              {state.staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} (Advance: {formatLKR(s.advanceBalanceLkr)})
                </option>
              ))}
            </Select>

            <div className="grid grid-cols-2 gap-3">
              <Select
                label="Payment type"
                value={kind}
                onChange={(e) =>
                  handleKindChange(e.target.value as PayrollRecord["kind"])
                }
              >
                {PAYROLL_KINDS.map((k) => (
                  <option key={k.value} value={k.value}>
                    {k.label}
                  </option>
                ))}
              </Select>

              <Input
                label="Gross amount (LKR)"
                type="number"
                min="1"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>

            {kind !== "Advance" && (selectedStaff?.advanceBalanceLkr ?? 0) > 0 && (
              <div className="rounded-xl bg-gold-soft/60 border border-gold-border p-3 space-y-2.5">
                <label className="flex items-center gap-2 text-xs font-medium text-[#6E470A] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settleAdvance}
                    onChange={(e) => setSettleAdvance(e.target.checked)}
                    className="accent-primary"
                  />
                  <span>
                    Settle outstanding advance (available:{" "}
                    {formatLKR(selectedStaff?.advanceBalanceLkr ?? 0)})
                  </span>
                </label>
                {settleAdvance && (
                  <Input
                    label="Advance deducted at settlement (LKR)"
                    type="number"
                    min="0"
                    max={maxSettle}
                    value={customSettle}
                    onChange={(e) => setCustomSettle(e.target.value)}
                  />
                )}
              </div>
            )}

            <Input
              label="Note (shown as Type in ledger)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. December salary / Overtime 6 hrs"
            />

            <div className="rounded-xl bg-surface-muted border border-border px-4 py-3 space-y-1 text-xs">
              <div className="flex items-center justify-between text-ink-secondary">
                <span>
                  {kind === "Advance"
                    ? "P&L impact (deferred until settlement)"
                    : "Gross expense (→ Monthly P&L)"}
                </span>
                <span className="font-semibold text-ink tabular-nums">
                  {kind === "Advance" ? "Rs. 0" : formatLKR(grossNum)}
                </span>
              </div>
              {previewDeduct > 0 && (
                <div className="flex items-center justify-between text-gold">
                  <span>Advance settled</span>
                  <span className="font-semibold tabular-nums">
                    − {formatLKR(previewDeduct)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between pt-1 border-t border-border/70">
                <span className="font-semibold text-ink">
                  Net cash payout (→ Cash Register)
                </span>
                <span className="text-base font-bold text-ink tabular-nums">
                  {formatLKR(previewNet)}
                </span>
              </div>
            </div>

            {error && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            <Button
              variant="primary"
              size="pos"
              className="w-full"
              disabled={submitting}
              onClick={handleRecordPayroll}
            >
              {submitting ? "Posting payroll..." : "Confirm payroll entry"}
            </Button>
          </CardContent>
        </Card>

        <Card className="lg:col-span-7">
          <CardHeader className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>Payroll &amp; advance ledger</CardTitle>
              <select
                value={filterStaffId}
                onChange={(e) => setFilterStaffId(e.target.value)}
                aria-label="Filter by staff"
                className="h-8 px-2.5 rounded-lg border border-border bg-surface text-xs text-ink"
              >
                <option value="all">All staff</option>
                {state.staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setFilterKind("all")}
                className={cn(
                  "px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer",
                  filterKind === "all"
                    ? "bg-forest-900 text-white border-forest-900"
                    : "bg-surface text-ink-secondary border-border hover:bg-surface-muted"
                )}
              >
                All types
              </button>
              {PAYROLL_KINDS.map((k) => (
                <button
                  key={k.value}
                  type="button"
                  onClick={() => setFilterKind(k.value)}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer",
                    filterKind === k.value
                      ? "bg-forest-900 text-white border-forest-900"
                      : "bg-surface text-ink-secondary border-border hover:bg-surface-muted"
                  )}
                >
                  {k.label}
                </button>
              ))}
            </div>
          </CardHeader>

          <CardContent>
            <div className="overflow-x-auto border border-border rounded-xl">
              <table className="w-full text-xs">
                <thead className="bg-surface-muted text-ink-secondary">
                  <tr>
                    <th className="text-left px-3.5 py-2.5 font-semibold">Date</th>
                    <th className="text-left px-3.5 py-2.5 font-semibold">Staff</th>
                    <th className="text-left px-3.5 py-2.5 font-semibold">Type</th>
                    <th className="text-right px-3.5 py-2.5 font-semibold">Gross</th>
                    <th className="text-right px-3.5 py-2.5 font-semibold">Adv. settled</th>
                    <th className="text-right px-3.5 py-2.5 font-semibold">Net paid</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredRecords.map((rec) => (
                    <tr key={rec.id}>
                      <td className="px-3.5 py-2.5 text-ink-muted tabular-nums">
                        {rec.date}
                      </td>
                      <td className="px-3.5 py-2.5 font-semibold text-ink">
                        {rec.staffName}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <Badge
                          variant={rec.kind === "Advance" ? "gold" : "primary"}
                          title={rec.kind}
                        >
                          {rec.note?.trim() || rec.kind}
                        </Badge>
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums">
                        {formatLKR(rec.grossAmountLkr)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums text-gold">
                        {rec.advanceDeductedLkr > 0
                          ? `− ${formatLKR(rec.advanceDeductedLkr)}`
                          : "—"}
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums font-bold text-ink">
                        {formatLKR(rec.netPaidLkr)}
                      </td>
                    </tr>
                  ))}
                  {filteredRecords.length === 0 && (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-4 py-6 text-center text-ink-muted"
                      >
                        No payroll records match this filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Add Staff Modal */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add staff member"
        size="sm"
      >
        <div className="space-y-4">
          <Input
            label="Full name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="e.g. Sunil Jayasinghe"
          />
          <Input
            label="Role / Title"
            value={newRole}
            onChange={(e) => setNewRole(e.target.value)}
          />
          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Pay type"
              value={newPayType}
              onChange={(e) =>
                setNewPayType(e.target.value as "Monthly" | "Daily")
              }
            >
              <option value="Monthly">Monthly</option>
              <option value="Daily">Daily</option>
            </Select>
            <Input
              label="Base rate (LKR)"
              type="number"
              min="1"
              value={newRate}
              onChange={(e) => setNewRate(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="md" onClick={() => setAddOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button variant="primary" size="md" onClick={handleAddStaff} disabled={submitting}>
              {submitting ? "Saving..." : "Save staff"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
