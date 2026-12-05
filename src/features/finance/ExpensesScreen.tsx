import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Receipt } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { cn, createUniqueId, formatLKR } from "@/lib/utils";
import { useMillStore } from "@/store/millStore";

export function ExpensesScreen() {
  const { state, addExpense, addExpenseCategory } = useMillStore();
  const [categoryId, setCategoryId] = useState(
    state.expenseCategories[0]?.id ?? ""
  );
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"Cash" | "Bank Transfer">(
    "Cash"
  );
  const [includedInInventoryCost, setIncludedInInventoryCost] = useState(false);
  const [filterCatId, setFilterCatId] = useState<string>("all");
  const [error, setError] = useState("");

  const [catOpen, setCatOpen] = useState(false);
  const [newCatName, setNewCatName] = useState("");
  const [newCatPnl, setNewCatPnl] = useState(true);
  const [catError, setCatError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const postingRef = useRef(false);

  const selectedCategory = state.expenseCategories.find(
    (c) => c.id === categoryId
  );

  // Sync inventory-cost exclusion flag automatically when category changes
  useEffect(() => {
    if (selectedCategory) {
      setIncludedInInventoryCost(!selectedCategory.includeInPnl);
    }
  }, [selectedCategory?.id, selectedCategory?.includeInPnl]);

  const totalPnlExpenses = useMemo(
    () =>
      state.expenses
        .filter((e) => e.includeInPnl)
        .reduce((s, e) => s + e.amountLkr, 0),
    [state.expenses]
  );

  const totalInventoryCostExpenses = useMemo(
    () =>
      state.expenses
        .filter((e) => !e.includeInPnl)
        .reduce((s, e) => s + e.amountLkr, 0),
    [state.expenses]
  );

  const filteredExpenses = useMemo(() => {
    if (filterCatId === "all") return state.expenses;
    return state.expenses.filter((e) => e.categoryId === filterCatId);
  }, [state.expenses, filterCatId]);

  const handleAddExpense = () => {
    if (postingRef.current || submitting) return;
    postingRef.current = true;
    setSubmitting(true);
    setError("");
    const res = addExpense({
      clientTxnId: createUniqueId("exp"),
      categoryId,
      description,
      amountLkr: Number(amount) || 0,
      paymentMethod,
      includeInPnl: !includedInInventoryCost,
    });
    postingRef.current = false;
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error ?? "Unable to record expense.");
      return;
    }
    setDescription("");
    setAmount("");
  };

  const handleAddCategory = () => {
    if (postingRef.current || submitting) return;
    postingRef.current = true;
    setSubmitting(true);
    setCatError("");
    const res = addExpenseCategory(
      newCatName,
      newCatPnl,
      createUniqueId("cat")
    );
    postingRef.current = false;
    setSubmitting(false);
    if (!res.ok) {
      setCatError(res.error ?? "Invalid category.");
      return;
    }
    setNewCatName("");
    setCatOpen(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-ink leading-tight">
            Expenses
          </h1>
          <p className="text-xs sm:text-sm text-ink-secondary mt-1">
            Electricity, water, transport, machine repair, fuel, bottle purchasing, packaging &amp; custom categories. Inventory-cost items are not deducted again from P&amp;L.
          </p>
        </div>

        <Button variant="outline" size="md" onClick={() => setCatOpen(true)}>
          <Plus className="w-4 h-4" />
          <span>New category</span>
        </Button>
      </div>

      {/* P&L vs Inventory Cost Split Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="p-4">
          <div className="text-xs text-ink-secondary">
            Operating expenses (→ Monthly P&amp;L)
          </div>
          <div className="text-2xl font-bold text-ink tabular-nums mt-1">
            {formatLKR(totalPnlExpenses)}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-ink-secondary">
            Already in Inventory Cost (Excluded from P&amp;L)
          </div>
          <div className="text-2xl font-bold text-gold tabular-nums mt-1">
            {formatLKR(totalInventoryCostExpenses)}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-ink-secondary">
            Total recorded expenses
          </div>
          <div className="text-2xl font-bold text-primary tabular-nums mt-1">
            {formatLKR(totalPnlExpenses + totalInventoryCostExpenses)}
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <Card className="lg:col-span-4">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Receipt className="w-4 h-4 text-primary" />
              <span>Record expense</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <Select
              label="Expense category"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
            >
              {state.expenseCategories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name} {cat.includeInPnl ? "" : "(Inventory cost)"}
                </option>
              ))}
            </Select>

            <Input
              label="Description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Monthly water bill"
            />

            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Amount (LKR)"
                type="number"
                min="1"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="4500"
              />
              <Select
                label="Payment"
                value={paymentMethod}
                onChange={(e) =>
                  setPaymentMethod(e.target.value as "Cash" | "Bank Transfer")
                }
              >
                <option value="Cash">Cash</option>
                <option value="Bank Transfer">Bank Transfer</option>
              </Select>
            </div>

            {/* Explicit P&L / Inventory Cost Rule Control */}
            <div
              className={cn(
                "rounded-xl border p-3 space-y-2",
                includedInInventoryCost
                  ? "bg-gold-soft/60 border-gold-border"
                  : "bg-primary-soft/60 border-primary-border"
              )}
            >
              <label className="flex items-start gap-2 text-xs text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={includedInInventoryCost}
                  onChange={(e) =>
                    setIncludedInInventoryCost(e.target.checked)
                  }
                  className="mt-0.5 accent-primary"
                />
                <span>
                  Already included in <strong>Inventory Cost</strong> (do not deduct again in P&amp;L operating expenses)
                </span>
              </label>

              <div className="text-[11px] font-semibold">
                {includedInInventoryCost ? (
                  <span className="text-[#8F5F14]">
                    Rule: Excluded from P&amp;L Operating Expenses (prevents double deduction)
                  </span>
                ) : (
                  <span className="text-forest-900">
                    Rule: Deducted as Operating Expense in Monthly P&amp;L
                  </span>
                )}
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
              onClick={handleAddExpense}
            >
              {submitting ? "Saving..." : "Save expense"}
            </Button>
          </CardContent>
        </Card>

        <Card className="lg:col-span-8">
          <CardHeader className="space-y-3">
            <CardTitle>Recorded expenses</CardTitle>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setFilterCatId("all")}
                className={cn(
                  "px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer",
                  filterCatId === "all"
                    ? "bg-forest-900 text-white border-forest-900"
                    : "bg-surface text-ink-secondary border-border hover:bg-surface-muted"
                )}
              >
                All
              </button>
              {state.expenseCategories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setFilterCatId(cat.id)}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer",
                    filterCatId === cat.id
                      ? "bg-forest-900 text-white border-forest-900"
                      : "bg-surface text-ink-secondary border-border hover:bg-surface-muted"
                  )}
                >
                  {cat.name}
                </button>
              ))}
            </div>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto border border-border rounded-xl">
              <table className="w-full text-xs">
                <thead className="bg-surface-muted text-ink-secondary">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">Date</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Category</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Description</th>
                    <th className="text-left px-4 py-2.5 font-semibold">P&amp;L Rule</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Method</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredExpenses.map((exp) => (
                    <tr key={exp.id}>
                      <td className="px-4 py-2.5 text-ink-muted tabular-nums">
                        {exp.date}
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-ink">
                        {exp.categoryName}
                      </td>
                      <td className="px-4 py-2.5 text-ink-secondary">
                        {exp.description}
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge variant={exp.includeInPnl ? "primary" : "gold"}>
                          {exp.includeInPnl
                            ? "Operating P&L"
                            : "Inventory Cost (Excl.)"}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 text-ink-secondary">
                        {exp.paymentMethod}
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold text-ink tabular-nums">
                        {formatLKR(exp.amountLkr)}
                      </td>
                    </tr>
                  ))}
                  {filteredExpenses.length === 0 && (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-4 py-6 text-center text-ink-muted"
                      >
                        No expenses recorded in this category yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* New Category Modal */}
      <Modal
        open={catOpen}
        onClose={() => setCatOpen(false)}
        title="Add expense category"
        size="sm"
      >
        <div className="space-y-4">
          <Input
            label="Category name"
            value={newCatName}
            onChange={(e) => setNewCatName(e.target.value)}
            placeholder="e.g. Lab testing, Security"
          />

          <label className="flex items-start gap-2.5 text-xs text-ink-secondary cursor-pointer">
            <input
              type="checkbox"
              checked={newCatPnl}
              onChange={(e) => setNewCatPnl(e.target.checked)}
              className="mt-0.5 accent-primary"
            />
            <span>
              Include in monthly P&amp;L operating expenses (uncheck if already included in Inventory Cost / COGS).
            </span>
          </label>

          {catError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {catError}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="md" onClick={() => setCatOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button variant="primary" size="md" onClick={handleAddCategory} disabled={submitting}>
              {submitting ? "Adding..." : "Add category"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
