import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  CornerDownLeft,
  Minus,
  Plus,
  ScanBarcode,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { litersToMl, roundCurrencyLkr } from "@/lib/accounting";
import { hasPermission } from "@/lib/rbac";
import { createUniqueId, formatLiters, formatLKR } from "@/lib/utils";
import { useMillStore } from "@/store/millStore";
import type { NavRouteId } from "@/types/system";
import { ReceiptModal, type ReceiptTarget } from "./ReceiptModal";

interface QuickCartLine {
  productId: string;
  qty: number;
}

interface GlobalQuickScanPosProps {
  activeRoute: NavRouteId;
  externalScanSignal?: { code: string; seq: number } | null;
}

/**
 * Listens globally for USB barcode scans across ANY screen (excluding Sales POS which handles its own cart),
 * opens an instant Quick Bill modal, and prints immediately on Enter while deducting bulk oil stock and
 * updating Cash Register, Profit & Loss, and Reports.
 */
export function GlobalQuickScanPos({
  activeRoute,
  externalScanSignal,
}: GlobalQuickScanPosProps) {
  const { state, completeSale } = useMillStore();
  const [cart, setCart] = useState<QuickCartLine[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [draftTxnId, setDraftTxnId] = useState(() => createUniqueId("qtxn"));
  const [customerLabel, setCustomerLabel] = useState("Walk-in");
  const [discountInput, setDiscountInput] = useState("0");
  const [scanError, setScanError] = useState("");
  const [toastAlert, setToastAlert] = useState("");
  const [receiptTarget, setReceiptTarget] = useState<ReceiptTarget | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const postingRef = useRef(false);
  const modalOpenRef = useRef(modalOpen);
  modalOpenRef.current = modalOpen;
  const cartRef = useRef(cart);
  cartRef.current = cart;
  const processedSeqRef = useRef<number>(0);

  const canSell = hasPermission(state.role, "pos:checkout");

  const enrichedLines = useMemo(
    () =>
      cart
        .map((line) => {
          const prod = state.products.find((p) => p.id === line.productId);
          if (!prod) return null;
          return {
            productId: prod.id,
            sizeLabel: prod.sizeLabel,
            litersPerBottle: prod.litersPerBottle,
            unitPriceLkr: prod.priceLkr,
            qty: line.qty,
            lineTotalLkr: line.qty * roundCurrencyLkr(prod.priceLkr),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null),
    [cart, state.products]
  );

  const totalBulkMl = litersToMl(state.bulkOilL);
  const cartMl = enrichedLines.reduce(
    (sum, item) => sum + item.qty * litersToMl(item.litersPerBottle),
    0
  );
  const remainingBulkMl = Math.max(0, totalBulkMl - cartMl);
  const subtotalLkr = enrichedLines.reduce((s, i) => s + i.lineTotalLkr, 0);
  const rawDiscount = Number(discountInput);
  const discountLkr =
    Number.isFinite(rawDiscount) && rawDiscount > 0
      ? Math.min(subtotalLkr, roundCurrencyLkr(rawDiscount))
      : 0;
  const totalPayable = Math.max(0, subtotalLkr - discountLkr);
  const totalBottles = enrichedLines.reduce((s, i) => s + i.qty, 0);
  const totalLiters = Number((cartMl / 1000).toFixed(2));

  const showFloatingToast = useCallback((msg: string) => {
    setToastAlert(msg);
    window.setTimeout(() => {
      setToastAlert((cur) => (cur === msg ? "" : cur));
    }, 3500);
  }, []);

  const processScannedCode = useCallback(
    (rawCode: string) => {
      if (!canSell) return;
      const query = rawCode.trim().toLowerCase();
      if (!query) return;

      const match = state.products.find(
        (p) =>
          p.barcode.toLowerCase() === query ||
          p.sizeLabel.toLowerCase() === query
      );

      if (!match) {
        if (modalOpenRef.current) {
          setScanError(`No bottle SKU found for "${rawCode.trim()}".`);
        } else {
          showFloatingToast(`Unknown barcode "${rawCode.trim()}".`);
        }
        return;
      }

      const unitMl = litersToMl(match.litersPerBottle);
      const usedMl = cartRef.current.reduce((sum, line) => {
        const p = state.products.find((x) => x.id === line.productId);
        return p ? sum + line.qty * litersToMl(p.litersPerBottle) : sum;
      }, 0);
      const freeMl = Math.max(0, litersToMl(state.bulkOilL) - usedMl);

      if (unitMl > freeMl) {
        const msg = `Insufficient bulk oil for ${match.sizeLabel}: only ${(freeMl / 1000).toFixed(2)} L left in tank.`;
        if (modalOpenRef.current) {
          setScanError(msg);
        } else {
          showFloatingToast(msg);
        }
        return;
      }

      setScanError("");
      if (!modalOpenRef.current) {
        setDraftTxnId(createUniqueId("qtxn"));
        setCustomerLabel("Walk-in");
        setDiscountInput("0");
        setSubmitting(false);
        postingRef.current = false;
        modalOpenRef.current = true;
        setModalOpen(true);
      }

      setCart((prev) => {
        const existing = prev.find((l) => l.productId === match.id);
        if (existing) {
          return prev.map((l) =>
            l.productId === match.id ? { ...l, qty: l.qty + 1 } : l
          );
        }
        return [...prev, { productId: match.id, qty: 1 }];
      });
    },
    [canSell, state.products, state.bulkOilL, showFloatingToast]
  );

  // Triggered explicitly from TopBar Quick Scan bar on ANY page (strictly once per scan seq)
  useEffect(() => {
    if (!externalScanSignal?.code) return;
    if (externalScanSignal.seq <= processedSeqRef.current) return;
    processedSeqRef.current = externalScanSignal.seq;
    processScannedCode(externalScanSignal.code);
  }, [externalScanSignal, processScannedCode]);

  const handleCloseQuickModal = useCallback(() => {
    setModalOpen(false);
    setCart([]);
    setScanError("");
    setSubmitting(false);
    postingRef.current = false;
  }, []);

  const handleConfirmAndPrint = useCallback(() => {
    if (postingRef.current || submitting || enrichedLines.length === 0) return;
    postingRef.current = true;
    setSubmitting(true);
    setScanError("");

    const res = completeSale({
      clientTxnId: draftTxnId,
      items: enrichedLines.map((i) => ({ productId: i.productId, qty: i.qty })),
      customerLabel,
      paymentMethod: "Cash",
      discountLkr,
      tenderedLkr: totalPayable,
    });

    if (!res.ok || !res.data) {
      setScanError(res.error ?? "Unable to complete sale.");
      setSubmitting(false);
      postingRef.current = false;
      return;
    }

    setModalOpen(false);
    setCart([]);
    setSubmitting(false);
    postingRef.current = false;
    setDraftTxnId(createUniqueId("qtxn"));
    setReceiptTarget({ kind: "sale", bill: res.data, isReprint: false });
  }, [
    submitting,
    enrichedLines,
    completeSale,
    draftTxnId,
    customerLabel,
    discountLkr,
    totalPayable,
  ]);

  // Global USB keyboard-wedge barcode capture across ALL screens (when not inside another input)
  useEffect(() => {
    if (
      !state.isAuthenticated ||
      !canSell ||
      state.hardware.scannerMode !== "USB Keyboard Wedge (Enter)" ||
      Boolean(receiptTarget)
    ) {
      return;
    }
    // SalesPosScreen runs its own scanner when Quick Bill Modal isn't open
    if (activeRoute === "sales-pos" && !modalOpen) {
      return;
    }

    let buffer = "";
    let lastKeyTime = 0;

    const onKeyDown = (e: KeyboardEvent) => {
      const activeTag = document.activeElement?.tagName;
      if (
        activeTag === "INPUT" ||
        activeTag === "TEXTAREA" ||
        activeTag === "SELECT"
      ) {
        return;
      }

      const now = Date.now();
      if (now - lastKeyTime > 120) {
        buffer = "";
      }
      lastKeyTime = now;

      if (e.key === "Enter" && buffer.length >= 4) {
        e.preventDefault();
        e.stopPropagation();
        const code = buffer;
        buffer = "";
        processScannedCode(code);
        return;
      }

      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        buffer += e.key;
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [
    state.isAuthenticated,
    canSell,
    state.hardware.scannerMode,
    activeRoute,
    modalOpen,
    receiptTarget,
    processScannedCode,
  ]);

  // Press Enter inside Quick Scan Bill Modal -> Complete Sale, Deduct Stock & Print immediately!
  useEffect(() => {
    if (!modalOpen || receiptTarget) return;
    let armed = false;
    const armTimer = window.setTimeout(() => {
      armed = true;
    }, 100);

    const onModalEnter = (e: KeyboardEvent) => {
      if (!armed || e.repeat) return;
      if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        handleConfirmAndPrint();
      }
    };

    window.addEventListener("keydown", onModalEnter);
    return () => {
      window.clearTimeout(armTimer);
      window.removeEventListener("keydown", onModalEnter);
    };
  }, [modalOpen, receiptTarget, handleConfirmAndPrint]);

  const updateQuickQty = (productId: string, delta: number) => {
    const product = state.products.find((p) => p.id === productId);
    if (!product) return;
    setScanError("");
    const unitMl = litersToMl(product.litersPerBottle);

    setCart((prev) => {
      const usedMl = prev.reduce((sum, line) => {
        const p = state.products.find((x) => x.id === line.productId);
        return p ? sum + line.qty * litersToMl(p.litersPerBottle) : sum;
      }, 0);
      const freeMl = Math.max(0, litersToMl(state.bulkOilL) - usedMl);

      if (delta > 0 && unitMl > freeMl) {
        setScanError(
          `Only ${(freeMl / 1000).toFixed(2)} L bulk oil left in tank.`
        );
        return prev;
      }

      const updated = prev
        .map((line) =>
          line.productId === productId
            ? { ...line, qty: line.qty + delta }
            : line
        )
        .filter((line) => line.qty > 0);

      if (updated.length === 0) {
        setModalOpen(false);
      }
      return updated;
    });
  };

  return (
    <>
      {toastAlert && (
        <div
          role="alert"
          className="fixed bottom-5 right-5 z-50 rounded-xl bg-forest-950 text-white px-4 py-3 text-xs font-medium shadow-lg border border-white/15 flex items-center gap-2.5"
        >
          <ScanBarcode className="w-4 h-4 text-gold shrink-0" />
          <span>{toastAlert}</span>
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={handleCloseQuickModal}
        title="Quick Scan Bill · Ready to Print"
        subtitle="Scan more bottles to add, or press Enter to complete sale, deduct bulk stock & print."
        size="md"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-primary-soft/60 border border-primary-border px-4 py-2.5 text-xs">
            <span className="font-medium text-forest-900">
              {totalBottles} bottles · {formatLiters(totalLiters)} deducted from bulk
            </span>
            <Badge variant={remainingBulkMl > 0 ? "primary" : "gold"}>
              Bulk left: {(remainingBulkMl / 1000).toFixed(2)} L
            </Badge>
          </div>

          <ul className="divide-y divide-border max-h-56 overflow-y-auto border border-border rounded-xl px-3">
            {enrichedLines.map((line) => (
              <li
                key={line.productId}
                className="py-2.5 flex items-center justify-between gap-2 text-sm"
              >
                <div>
                  <div className="font-semibold text-ink">
                    Coconut Oil {line.sizeLabel}
                  </div>
                  <div className="text-xs text-ink-muted tabular-nums">
                    {line.qty} × {formatLKR(line.unitPriceLkr)}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <div className="inline-flex items-center rounded-lg border border-border bg-surface-muted">
                    <button
                      type="button"
                      onClick={() => updateQuickQty(line.productId, -1)}
                      className="p-1.5 hover:text-ink text-ink-secondary cursor-pointer"
                      aria-label={`Decrease ${line.sizeLabel}`}
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="px-2 text-xs font-semibold tabular-nums">
                      {line.qty}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateQuickQty(line.productId, 1)}
                      className="p-1.5 hover:text-ink text-ink-secondary cursor-pointer"
                      aria-label={`Increase ${line.sizeLabel}`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <span className="w-20 text-right font-bold text-ink tabular-nums">
                    {formatLKR(line.lineTotalLkr)}
                  </span>

                  <button
                    type="button"
                    onClick={() => updateQuickQty(line.productId, -line.qty)}
                    className="p-1 text-ink-muted hover:text-red-600 cursor-pointer"
                    aria-label={`Remove ${line.sizeLabel}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1">
                Customer
              </label>
              <input
                type="text"
                maxLength={60}
                value={customerLabel}
                onChange={(e) => setCustomerLabel(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-border bg-surface text-xs text-ink focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1">
                Discount (LKR)
              </label>
              <input
                type="number"
                min="0"
                max={subtotalLkr}
                value={discountInput}
                onChange={(e) => setDiscountInput(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-border bg-surface text-xs text-ink tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>
          </div>

          <div className="rounded-xl bg-surface-muted border border-border px-4 py-3 flex items-center justify-between">
            <span className="text-sm font-semibold text-ink">
              Total cash payable
            </span>
            <span className="text-2xl font-bold text-forest-900 tabular-nums">
              {formatLKR(totalPayable)}
            </span>
          </div>

          {scanError && (
            <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {scanError}
            </p>
          )}

          <div className="flex justify-end gap-2.5 pt-1">
            <Button
              variant="outline"
              size="md"
              onClick={handleCloseQuickModal}
              disabled={submitting}
            >
              Cancel (Esc)
            </Button>
            <Button
              variant="primary"
              size="pos"
              onClick={handleConfirmAndPrint}
              disabled={submitting || enrichedLines.length === 0}
              autoFocus
            >
              <CornerDownLeft className="w-4 h-4" />
              <span>
                {submitting ? "Printing..." : "Complete & Print Bill (Enter)"}
              </span>
            </Button>
          </div>
        </div>
      </Modal>

      <ReceiptModal
        target={receiptTarget}
        autoPrint
        onClose={() => setReceiptTarget(null)}
      />
    </>
  );
}
