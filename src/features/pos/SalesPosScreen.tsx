import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  Barcode,
  CheckCircle2,
  Minus,
  Plus,
  Printer,
  ScanBarcode,
  Trash2,
} from "lucide-react";
import { Code128Barcode } from "@/components/pos/Code128Barcode";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { ProductCreationModal } from "@/features/products/ProductCreationModal";
import { litersToMl, mlToLiters, roundCurrencyLkr } from "@/lib/accounting";
import { hasPermission } from "@/lib/rbac";
import { cn, createUniqueId, formatLiters, formatLKR } from "@/lib/utils";
import { sanitizeSearchQuery } from "@/lib/validation";
import { useMillStore } from "@/store/millStore";
import type { NavRouteId, SaleBill } from "@/types/system";
import { ReceiptModal, type ReceiptTarget } from "./ReceiptModal";

interface CartLine {
  productId: string;
  qty: number;
}

interface SalesPosScreenProps {
  onNavigate: (route: NavRouteId) => void;
}

function createTxnId(): string {
  return createUniqueId("txn");
}

export function SalesPosScreen({ onNavigate }: SalesPosScreenProps) {
  const { state, completeSale } = useMillStore();
  const [scanInput, setScanInput] = useState("");
  const [customerLabel, setCustomerLabel] = useState("Walk-in");
  const [discountInput, setDiscountInput] = useState("0");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [draftTxnId, setDraftTxnId] = useState<string>(createTxnId);
  const [scanAlert, setScanAlert] = useState<string>("");
  const [scanFeedback, setScanFeedback] = useState<string>("");
  const [createSizeOpen, setCreateSizeOpen] = useState(false);
  const [barcodeSheetOpen, setBarcodeSheetOpen] = useState(false);
  const [lastCompletedBill, setLastCompletedBill] = useState<SaleBill | null>(
    null
  );
  const [receiptTarget, setReceiptTarget] = useState<ReceiptTarget | null>(null);
  const scanRef = useRef<HTMLInputElement>(null);
  const billCardRef = useRef<HTMLDivElement>(null);
  const lastScanEnterAtRef = useRef<number>(0);
  const postingRef = useRef<boolean>(false);

  const focusScanIfDesktop = () => {
    if (typeof window !== "undefined" && window.innerWidth >= 1024) {
      scanRef.current?.focus({ preventScroll: true });
    }
  };

  const nextBillNo = `SALE-${String(state.nextSaleSeq).padStart(5, "0")}`;

  const totalBulkMl = litersToMl(state.bulkOilL);
  const cartMl = useMemo(
    () =>
      cart.reduce((sum, line) => {
        const prod = state.products.find((p) => p.id === line.productId);
        return prod ? sum + line.qty * litersToMl(prod.litersPerBottle) : sum;
      }, 0),
    [cart, state.products]
  );
  const remainingBulkMl = Math.max(0, totalBulkMl - cartMl);

  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth >= 1024) {
      scanRef.current?.focus();
    }
  }, []);

  const addProductToBill = useCallback(
    (productId: string, viaScan = false) => {
      const product = state.products.find((p) => p.id === productId);
      if (!product) return;

      const unitMl = litersToMl(product.litersPerBottle);
      setScanAlert("");
      if (viaScan) {
        lastScanEnterAtRef.current = Date.now();
      }
      setCart((prev) => {
        const usedMl = prev.reduce((sum, line) => {
          const p = state.products.find((x) => x.id === line.productId);
          return p ? sum + line.qty * litersToMl(p.litersPerBottle) : sum;
        }, 0);
        const freeMl = Math.max(0, litersToMl(state.bulkOilL) - usedMl);

        if (unitMl > freeMl) {
          setScanFeedback("");
          setScanAlert(
            `Insufficient bulk oil for ${product.sizeLabel}: only ${(freeMl / 1000).toFixed(2)} L remaining in tank.`
          );
          return prev;
        }
        if (viaScan) {
          setScanFeedback(
            `Scanned ${product.sizeLabel} (${product.barcode}) — press Enter to print cash bill.`
          );
        }
        const existing = prev.find((line) => line.productId === productId);
        if (existing) {
          return prev.map((line) =>
            line.productId === productId ? { ...line, qty: line.qty + 1 } : line
          );
        }
        return [...prev, { productId, qty: 1 }];
      });
    },
    [state.products, state.bulkOilL]
  );

  const enrichedCart = useMemo(
    () =>
      cart
        .map((line) => {
          const product = state.products.find((p) => p.id === line.productId);
          if (!product) return null;
          return {
            productId: product.id,
            sizeLabel: product.sizeLabel,
            qty: line.qty,
            unitPriceLkr: product.priceLkr,
            litersPerBottle: product.litersPerBottle,
            lineTotal: line.qty * product.priceLkr,
            stockBottles: product.stockBottles,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null),
    [cart, state.products]
  );

  const totalBottles = enrichedCart.reduce((s, i) => s + i.qty, 0);
  const totalVolumeL = mlToLiters(
    enrichedCart.reduce((s, i) => s + i.qty * litersToMl(i.litersPerBottle), 0)
  );
  const subtotalPayable = enrichedCart.reduce((s, i) => s + i.lineTotal, 0);
  const rawDiscount = Number(discountInput);
  const discountLkr =
    Number.isFinite(rawDiscount) && rawDiscount > 0
      ? Math.min(subtotalPayable, roundCurrencyLkr(rawDiscount))
      : 0;
  const totalPayable = Math.max(0, subtotalPayable - discountLkr);

  const handleDirectCashPrint = useCallback(() => {
    if (postingRef.current || enrichedCart.length === 0) return;
    postingRef.current = true;
    setScanAlert("");

    const res = completeSale({
      clientTxnId: draftTxnId,
      items: enrichedCart.map((i) => ({ productId: i.productId, qty: i.qty })),
      customerLabel: customerLabel.trim() || "Walk-in",
      paymentMethod: "Cash",
      discountLkr,
      tenderedLkr: totalPayable,
    });

    postingRef.current = false;

    if (!res.ok || !res.data) {
      setScanAlert(res.error ?? "Unable to complete sale.");
      return;
    }

    setCart([]);
    setCustomerLabel("Walk-in");
    setDiscountInput("0");
    setScanFeedback("");
    setDraftTxnId(createTxnId());
    setLastCompletedBill(res.data);
    setReceiptTarget({ kind: "sale", bill: res.data, isReprint: false });
  }, [
    enrichedCart,
    completeSale,
    draftTxnId,
    customerLabel,
    discountLkr,
    totalPayable,
  ]);

  // Global USB keyboard-wedge barcode listener when no input/modal is focused
  useEffect(() => {
    if (
      state.hardware.scannerMode !== "USB Keyboard Wedge (Enter)" ||
      createSizeOpen ||
      barcodeSheetOpen ||
      Boolean(receiptTarget)
    ) {
      return;
    }

    let buffer = "";
    let lastKeyTime = 0;

    const handleKeyDown = (e: KeyboardEvent) => {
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
        const code = buffer.trim().toLowerCase();
        buffer = "";
        const match = state.products.find(
          (p) => p.barcode.toLowerCase() === code
        );
        if (match) {
          addProductToBill(match.id, true);
        } else {
          setScanFeedback("");
          setScanAlert(`No bottle SKU found for barcode "${code}".`);
        }
        return;
      }

      if (
        e.key === "Enter" &&
        buffer.length === 0 &&
        cart.length > 0 &&
        scanInput.trim().length === 0 &&
        now - lastScanEnterAtRef.current > 120
      ) {
        e.preventDefault();
        handleDirectCashPrint();
        return;
      }

      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        buffer += e.key;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    state.hardware.scannerMode,
    state.products,
    createSizeOpen,
    barcodeSheetOpen,
    receiptTarget,
    cart.length,
    scanInput,
    addProductToBill,
    handleDirectCashPrint,
  ]);

  const updateLineQty = (productId: string, delta: number) => {
    const product = state.products.find((p) => p.id === productId);
    if (!product) return;
    setScanAlert("");
    setScanFeedback("");
    const unitMl = litersToMl(product.litersPerBottle);

    setCart((prev) => {
      const usedMl = prev.reduce((sum, line) => {
        const p = state.products.find((x) => x.id === line.productId);
        return p ? sum + line.qty * litersToMl(p.litersPerBottle) : sum;
      }, 0);
      const freeMl = Math.max(0, litersToMl(state.bulkOilL) - usedMl);

      if (delta > 0 && unitMl > freeMl) {
        setScanAlert(
          `Only ${(freeMl / 1000).toFixed(2)} L bulk oil remaining for another ${product.sizeLabel}.`
        );
        return prev;
      }

      return prev
        .map((line) =>
          line.productId === productId ? { ...line, qty: line.qty + delta } : line
        )
        .filter((line) => line.qty > 0);
    });
  };

  const handleBarcodeSubmit = (e: FormEvent) => {
    e.preventDefault();
    const query = scanInput.trim().toLowerCase();
    if (!query) {
      if (
        cart.length > 0 &&
        !receiptTarget &&
        Date.now() - lastScanEnterAtRef.current > 120
      ) {
        handleDirectCashPrint();
      }
      return;
    }

    const match = state.products.find(
      (p) =>
        p.barcode.toLowerCase() === query ||
        p.sizeLabel.toLowerCase() === query
    );

    if (!match) {
      setScanFeedback("");
      setScanAlert(`No bottle SKU found for "${scanInput.trim()}".`);
      return;
    }

    addProductToBill(match.id, true);
    setScanInput("");
    scanRef.current?.focus();
  };

  const handleClearBill = () => {
    setCart([]);
    setDiscountInput("0");
    setScanAlert("");
    setScanFeedback("");
    setDraftTxnId(createTxnId());
  };

  const filteredProducts = useMemo(() => {
    const q = scanInput.trim().toLowerCase();
    if (!q) return state.products;
    return state.products.filter(
      (p) =>
        p.sizeLabel.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q)
    );
  }, [state.products, scanInput]);

  return (
    <div className="space-y-5">
      {/* Header + Mode Switcher + Scanner Ready Bar */}
      <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-ink leading-tight">
            Sales POS
          </h1>
          <p className="text-xs sm:text-sm text-ink-secondary mt-1">
            Scan a barcode or choose a bottle size.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
          <div className="inline-flex rounded-xl bg-surface border border-border p-1">
            <button
              type="button"
              className="px-3 sm:px-4 py-1.5 rounded-lg text-xs font-semibold bg-forest-900 text-white cursor-pointer"
            >
              Sell Oil
            </button>
            <button
              type="button"
              onClick={() => onNavigate("purchasing")}
              className="px-3 sm:px-4 py-1.5 rounded-lg text-xs font-semibold text-ink-secondary hover:text-ink cursor-pointer"
            >
              Purchase Coconut
            </button>
          </div>

          {lastCompletedBill && (
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                setReceiptTarget({
                  kind: "sale",
                  bill: lastCompletedBill,
                  isReprint: true,
                })
              }
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Reprint {lastCompletedBill.billNumber}</span>
            </Button>
          )}

          <Button
            variant="outline"
            size="sm"
            onClick={() => setBarcodeSheetOpen(true)}
          >
            <Barcode className="w-3.5 h-3.5 text-primary" />
            <span>Code 128 barcodes</span>
          </Button>

          {hasPermission(state.role, "products:manage") && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setCreateSizeOpen(true)}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New bottle size</span>
            </Button>
          )}

            <Badge variant={remainingBulkMl > 0 ? "primary" : "gold"} className="py-1.5 px-3 tabular-nums">
              <span>
                Bulk tank: {(remainingBulkMl / 1000).toFixed(2)} L left
              </span>
            </Badge>

            <Badge variant="primary" className="py-1.5 px-3">
              <ScanBarcode className="w-3.5 h-3.5" />
              <span>
                {state.hardware.scannerMode === "USB Keyboard Wedge (Enter)"
                  ? "Scanner ready"
                  : "Manual scan"}
              </span>
            </Badge>
          </div>
      </div>

      {/* Main 2-column POS Layout — scales fluidly edge-to-edge */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Scanner + Bottle Cards */}
        <div className="lg:col-span-7 xl:col-span-8 2xl:col-span-9 space-y-4">
          <form onSubmit={handleBarcodeSubmit} className="flex gap-2 sm:gap-2.5">
            <div className="relative flex-1 min-w-0">
              <ScanBarcode className="w-4 h-4 text-ink-muted absolute left-3 sm:left-3.5 top-1/2 -translate-y-1/2" />
              <input
                ref={scanRef}
                type="text"
                maxLength={64}
                value={scanInput}
                onChange={(e) => setScanInput(sanitizeSearchQuery(e.target.value))}
                placeholder="Scan barcode or search…"
                className="w-full h-11 pl-9 sm:pl-10 pr-3 sm:pr-4 rounded-xl border border-border bg-surface text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
              />
            </div>
            <Button type="submit" variant="secondary" size="lg" className="shrink-0 px-3.5 sm:px-5">
              Add scan
            </Button>
          </form>

          {scanFeedback && (
            <div className="rounded-lg bg-primary-soft border border-primary-border px-3.5 py-2 text-xs font-medium text-forest-900 flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-primary shrink-0" />
              <span>{scanFeedback}</span>
            </div>
          )}

          {scanAlert && (
            <div className="rounded-lg bg-gold-soft border border-gold-border px-3.5 py-2 text-xs font-medium text-[#8F5F14]">
              {scanAlert}
            </div>
          )}

          {/* Product Grid matching Figure 03 (2-column compact layout on mobile) */}
          <div className="grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-4 gap-2.5 sm:gap-4">
            {filteredProducts.map((product) => {
              const inCart =
                cart.find((c) => c.productId === product.id)?.qty ?? 0;
              const unitMl = Math.max(1, litersToMl(product.litersPerBottle));
              const maxAddable = Math.floor(remainingBulkMl / unitMl);
              const outOfStock = maxAddable <= 0 && inCart === 0;
              const atLimit = maxAddable <= 0 && inCart > 0;

              return (
                <Card
                  key={product.id}
                  className="p-3 sm:p-4 flex flex-col justify-between gap-2.5 sm:gap-3"
                >
                  <div className="flex items-center gap-2.5 sm:gap-3">
                    {/* Gold Bottle Graphic matching Figure 03 */}
                    <div className="w-8 h-11 sm:w-10 sm:h-13 rounded-t-xl rounded-b-lg bg-[#E4A944] border border-[#C4882B] flex flex-col items-center justify-center shrink-0 relative shadow-2xs">
                      <div className="w-3 sm:w-3.5 h-1.5 bg-forest-900 rounded-t-sm -mt-3 sm:-mt-3.5 mb-1 sm:mb-1.5" />
                      <span className="bg-white/95 text-forest-900 text-[7px] sm:text-[8px] font-bold px-1 py-0.5 rounded-xs tracking-wider">
                        OIL
                      </span>
                    </div>

                    <div className="min-w-0">
                      <div className="text-sm sm:text-base font-bold text-ink leading-tight truncate">
                        {product.sizeLabel}
                      </div>
                      <div className="text-xs sm:text-sm font-semibold text-primary tabular-nums mt-0.5">
                        {formatLKR(product.priceLkr)}
                      </div>
                      <div className="text-[10px] font-mono text-ink-muted truncate mt-0.5">
                        {product.barcode}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-1 text-[10.5px] sm:text-[11px]">
                    <span
                      className={cn(
                        "tabular-nums",
                        maxAddable <= 3
                          ? "text-gold font-semibold"
                          : "text-ink-muted"
                      )}
                    >
                      {maxAddable} avail
                    </span>
                    {inCart > 0 && (
                      <span className="font-semibold text-primary tabular-nums">
                        {inCart} in bill
                      </span>
                    )}
                  </div>

                  <Button
                    variant="secondary"
                    size="pos"
                    className="w-full min-h-10 sm:min-h-12 py-2 sm:py-3 px-2.5 sm:px-5 text-xs sm:text-[15px]"
                    disabled={outOfStock || atLimit}
                    onClick={() => {
                      addProductToBill(product.id);
                      focusScanIfDesktop();
                    }}
                  >
                    {outOfStock
                      ? "Low bulk oil"
                      : atLimit
                        ? "Limit reached"
                        : "+ Add to bill"}
                  </Button>
                </Card>
              );
            })}
          </div>
        </div>

        {/* Right: Current Bill Cart */}
        <div ref={billCardRef} className="lg:col-span-5 xl:col-span-4 2xl:col-span-3 lg:sticky lg:top-0">
          <Card className="p-4 sm:p-5 space-y-4">
          <div className="flex items-start justify-between border-b border-border pb-3">
            <div>
              <h2 className="text-base font-bold text-ink">Current bill</h2>
              <p className="text-xs text-ink-muted mt-0.5 tabular-nums">
                {nextBillNo} • {customerLabel || "Walk-in"} • Cash
              </p>
            </div>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={handleClearBill}
                className="text-xs font-medium text-ink-muted hover:text-red-600 cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>

          <div className="grid grid-cols-12 gap-2">
            <input
              type="text"
              value={customerLabel}
              onChange={(e) => setCustomerLabel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && cart.length > 0) {
                  e.preventDefault();
                  handleDirectCashPrint();
                }
              }}
              placeholder="Customer (Walk-in)"
              aria-label="Customer name"
              className="col-span-7 h-9 px-3 rounded-lg border border-border bg-surface-muted text-xs text-ink focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
            <input
              type="number"
              inputMode="decimal"
              min="0"
              max={subtotalPayable}
              value={discountInput}
              onChange={(e) => setDiscountInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && cart.length > 0) {
                  e.preventDefault();
                  handleDirectCashPrint();
                }
              }}
              placeholder="Discount"
              aria-label="Bill discount in LKR"
              className="col-span-5 h-9 px-3 rounded-lg border border-border bg-surface-muted text-xs text-ink tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </div>

          {/* Bill Line Items */}
          {enrichedCart.length === 0 ? (
            <div className="py-10 text-center space-y-1.5 border border-dashed border-border rounded-xl bg-surface-muted/40">
              <p className="text-sm font-medium text-ink-secondary">
                No bottles added yet
              </p>
              <p className="text-xs text-ink-muted">
                Scan a barcode or tap a bottle size to begin.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-border max-h-[280px] overflow-y-auto pr-1">
              {enrichedCart.map((line) => (
                <li
                  key={line.productId}
                  className="py-3 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-ink truncate">
                      {line.sizeLabel}
                    </div>
                    <div className="text-xs text-ink-muted tabular-nums">
                      {line.qty} × {formatLKR(line.unitPriceLkr)}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                    <div className="inline-flex items-center rounded-lg border border-border bg-surface-muted">
                      <button
                        type="button"
                        onClick={() => updateLineQty(line.productId, -1)}
                        className="p-2 sm:p-1.5 hover:text-ink text-ink-secondary cursor-pointer"
                        aria-label={`Decrease ${line.sizeLabel}`}
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="px-1.5 sm:px-2 text-xs font-semibold tabular-nums">
                        {line.qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateLineQty(line.productId, 1)}
                        className="p-2 sm:p-1.5 hover:text-ink text-ink-secondary cursor-pointer"
                        aria-label={`Increase ${line.sizeLabel}`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <span className="w-16 sm:w-20 text-right text-xs sm:text-sm font-bold text-ink tabular-nums">
                      {formatLKR(line.lineTotal)}
                    </span>

                    <button
                      type="button"
                      onClick={() =>
                        setCart((prev) =>
                          prev.filter((c) => c.productId !== line.productId)
                        )
                      }
                      className="p-1.5 sm:p-1 text-ink-muted hover:text-red-600 cursor-pointer"
                      aria-label={`Remove ${line.sizeLabel}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {/* Totals */}
          <div className="border-t border-border pt-3 space-y-1.5 text-sm">
            <div className="flex justify-between text-ink-secondary">
              <span>Bottles</span>
              <span className="font-semibold text-ink tabular-nums">
                {totalBottles}
              </span>
            </div>
            <div className="flex justify-between text-ink-secondary">
              <span>Oil volume</span>
              <span className="font-semibold text-ink tabular-nums">
                {formatLiters(totalVolumeL)}
              </span>
            </div>
            <div className="flex items-baseline justify-between pt-2 border-t border-border/70">
              <span className="text-sm font-semibold text-ink">
                Total payable
              </span>
              <span className="text-2xl font-bold text-ink tabular-nums">
                {formatLKR(totalPayable)}
              </span>
            </div>
          </div>

          <Button
            variant="primary"
            size="pos"
            className="w-full"
            disabled={enrichedCart.length === 0}
            onClick={handleDirectCashPrint}
          >
            Print Cash Bill (Enter)
          </Button>

          <p className="text-[11px] text-center text-ink-muted">
            Cash sale · Press Enter to print &amp; deduct stock immediately.
          </p>
        </Card>
        </div>
      </div>

      {/* Sticky Mobile Checkout Bar when items are in cart */}
      {enrichedCart.length > 0 && (
        <div className="lg:hidden sticky -bottom-4 -mx-3.5 px-3.5 py-2.5 bg-surface/95 backdrop-blur border-t border-border shadow-lg flex items-center justify-between gap-2 z-20">
          <button
            type="button"
            onClick={() =>
              billCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
            }
            className="text-left min-w-0 cursor-pointer"
          >
            <div className="text-[11px] font-medium text-ink-secondary tabular-nums">
              {totalBottles} {totalBottles === 1 ? "bottle" : "bottles"} · View bill
            </div>
            <div className="text-base font-bold text-ink tabular-nums truncate">
              {formatLKR(totalPayable)}
            </div>
          </button>
          <Button
            variant="primary"
            size="md"
            className="shrink-0"
            onClick={handleDirectCashPrint}
          >
            <Printer className="w-4 h-4" />
            <span>Print Bill</span>
          </Button>
        </div>
      )}

      {/* Screen 19 · Receipt Modal (auto-prints on sale completion) */}
      <ReceiptModal
        target={receiptTarget}
        autoPrint={Boolean(receiptTarget && !receiptTarget.isReprint)}
        onClose={() => {
          setReceiptTarget(null);
          focusScanIfDesktop();
        }}
      />

      {/* Screen 21 · Admin Add Bottle Size Modal */}
      <ProductCreationModal
        open={createSizeOpen}
        onClose={() => setCreateSizeOpen(false)}
      />

      {/* Internal Code 128 Barcode Reference & Test Scan Sheet */}
      <Modal
        open={barcodeSheetOpen}
        onClose={() => setBarcodeSheetOpen(false)}
        title="Internal Code 128 Barcodes"
        subtitle="One barcode per bottle size. Stock deduction equals bottle volume."
        size="lg"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {state.products.map((p) => (
            <div
              key={p.id}
              className="rounded-xl border border-border p-3.5 bg-surface-muted/40 flex flex-col justify-between gap-2.5"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-ink text-sm">{p.sizeLabel}</span>
                <span className="text-ink-secondary tabular-nums">
                  Deducts {formatLiters(p.litersPerBottle)} · {formatLKR(p.priceLkr)}
                </span>
              </div>

              <div className="bg-white rounded-lg border border-border p-2.5">
                <Code128Barcode value={p.barcode} height={36} />
              </div>

              <Button
                variant="secondary"
                size="sm"
                disabled={litersToMl(p.litersPerBottle) > remainingBulkMl}
                onClick={() => {
                  addProductToBill(p.id, true);
                  setBarcodeSheetOpen(false);
                  scanRef.current?.focus({ preventScroll: true });
                }}
              >
                <ScanBarcode className="w-3.5 h-3.5" />
                <span>Simulate scan ({p.sizeLabel})</span>
              </Button>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
}
