import { Code128Barcode } from "@/components/pos/Code128Barcode";
import { Badge } from "@/components/ui/Badge";
import { cn, formatLiters, formatLKR } from "@/lib/utils";
import type { HardwareSettings, PurchaseBill, SaleBill } from "@/types/system";

export type ReceiptTarget =
  | { kind: "sale"; bill: SaleBill; isReprint: boolean }
  | { kind: "purchase"; bill: PurchaseBill; isReprint: boolean };

interface ReceiptSheetProps {
  target: ReceiptTarget;
  hardware: HardwareSettings;
  printable?: boolean;
}

/**
 * Renders an 80mm / 58mm thermal receipt formatted using Settings -> Bill Format options.
 */
export function ReceiptSheet({
  target,
  hardware,
  printable = true,
}: ReceiptSheetProps) {
  const is58mm = hardware.printerWidth === "58 mm Thermal";
  const isLeftAligned = hardware.receiptHeaderAlign === "left";

  const dividerClass =
    hardware.billDividerStyle === "solid"
      ? "border-b border-solid border-border"
      : hardware.billDividerStyle === "none"
        ? ""
        : "border-b border-dashed border-border";

  const fontSizeClass =
    hardware.billFontSize === "compact"
      ? "text-[11px]"
      : hardware.billFontSize === "large"
        ? "text-[13px]"
        : "text-[12px]";

  const metaFontClass =
    hardware.billFontSize === "compact"
      ? "text-[10px]"
      : hardware.billFontSize === "large"
        ? "text-[12px]"
        : "text-[11px]";

  const showHeaderContact = hardware.showHeaderContact ?? true;
  const showBillTitle = hardware.showBillTitle ?? true;
  const showDateTime = hardware.showDateTime ?? true;
  const showPartyDetails = hardware.showPartyDetails ?? true;
  const showCashierOrRef = hardware.showCashierOrRef ?? true;
  const showWeightBreakdown = hardware.showWeightBreakdown ?? true;
  const showBarcode = hardware.showBarcode ?? true;
  const showSignatureLine = hardware.showSignatureLine ?? false;

  const billTitle =
    target.kind === "sale"
      ? hardware.saleBillTitle?.trim() || "SALES RECEIPT"
      : hardware.purchaseBillTitle?.trim() || "COCONUT PURCHASE BILL";

  const footerLines = [
    hardware.receiptFooterLine1,
    hardware.receiptFooterLine2,
    hardware.receiptFooterLine3,
  ]
    .map((line) => line?.trim() ?? "")
    .filter(Boolean);

  return (
    <div
      className={cn(
        printable && "print-receipt-area",
        "mx-auto bg-white border border-border rounded-xl p-5 shadow-xs font-mono text-ink space-y-3",
        fontSizeClass,
        is58mm ? "paper-58mm max-w-[250px]" : "max-w-[320px]"
      )}
    >
      {/* Customizable Header */}
      <div
        className={cn(
          isLeftAligned ? "text-left" : "text-center",
          dividerClass,
          dividerClass ? "pb-3" : "pb-1"
        )}
      >
        <div className="text-sm font-bold tracking-wide uppercase">
          {hardware.shopName?.trim() || "Ceylon Oil Mill"}
        </div>

        {hardware.receiptHeaderTagline?.trim() && (
          <div className={cn(metaFontClass, "font-medium text-ink-secondary mt-0.5")}>
            {hardware.receiptHeaderTagline.trim()}
          </div>
        )}

        {showHeaderContact && (
          <>
            {hardware.shopAddress?.trim() && (
              <div className={cn(metaFontClass, "text-ink-secondary mt-0.5")}>
                {hardware.shopAddress.trim()}
              </div>
            )}
            {hardware.shopPhone?.trim() && (
              <div className={cn(metaFontClass, "text-ink-secondary")}>
                Tel: {hardware.shopPhone.trim()}
              </div>
            )}
          </>
        )}

        {hardware.receiptHeaderExtra?.trim() && (
          <div className={cn(metaFontClass, "text-ink-muted mt-0.5")}>
            {hardware.receiptHeaderExtra.trim()}
          </div>
        )}

        {showBillTitle && billTitle && (
          <div className="mt-2 inline-block px-2 py-0.5 rounded border border-border bg-surface-muted/70 text-[10px] font-bold tracking-wider uppercase text-ink">
            {billTitle}
          </div>
        )}

        {target.isReprint && (
          <div className="mt-1.5">
            <Badge variant="gold">REPRINT COPY</Badge>
          </div>
        )}
        {target.bill.status === "Cancelled" && (
          <div className="mt-1">
            <Badge variant="danger">CANCELLED / VOID</Badge>
          </div>
        )}
      </div>

      {/* Bill Body */}
      {target.kind === "sale" ? (
        <>
          <div
            className={cn(
              "space-y-1",
              metaFontClass,
              dividerClass,
              dividerClass && "pb-2.5"
            )}
          >
            <div className="flex justify-between gap-2">
              <span>Bill No:</span>
              <span className="font-bold">{target.bill.billNumber}</span>
            </div>
            {showDateTime && (
              <div className="flex justify-between gap-2">
                <span>Date:</span>
                <span>{target.bill.createdAt}</span>
              </div>
            )}
            {showPartyDetails && (
              <div className="flex justify-between gap-2">
                <span>Customer:</span>
                <span className="text-right">{target.bill.customerLabel}</span>
              </div>
            )}
            {showCashierOrRef && (
              <div className="flex justify-between gap-2">
                <span>Cashier:</span>
                <span>{target.bill.cashierName}</span>
              </div>
            )}
          </div>

          <div
            className={cn(
              "space-y-2",
              dividerClass,
              dividerClass && "pb-2.5"
            )}
          >
            {target.bill.items.map((item) => (
              <div key={item.productId} className="space-y-0.5">
                <div className="flex justify-between gap-2 font-semibold">
                  <span>Coconut Oil {item.sizeLabel}</span>
                  <span>{formatLKR(item.lineTotalLkr)}</span>
                </div>
                <div className={cn(metaFontClass, "text-ink-muted")}>
                  {item.qty} × {formatLKR(item.unitPriceLkr)}
                </div>
              </div>
            ))}
          </div>

          <div
            className={cn(
              "space-y-1",
              metaFontClass,
              dividerClass,
              dividerClass && "pb-2.5"
            )}
          >
            <div className="flex justify-between gap-2">
              <span>Bottles / Volume</span>
              <span>
                {target.bill.totalBottles} ({formatLiters(target.bill.totalLiters)})
              </span>
            </div>
            {(target.bill.discountLkr ?? 0) > 0 && (
              <>
                <div className="flex justify-between gap-2 text-ink-muted">
                  <span>Subtotal</span>
                  <span>
                    {formatLKR(
                      target.bill.subtotalLkr ??
                        target.bill.totalAmountLkr + (target.bill.discountLkr ?? 0)
                    )}
                  </span>
                </div>
                <div className="flex justify-between gap-2 text-ink-muted">
                  <span>Discount</span>
                  <span>−{formatLKR(target.bill.discountLkr ?? 0)}</span>
                </div>
              </>
            )}
            <div className="flex justify-between gap-2 text-sm font-bold pt-1">
              <span>TOTAL</span>
              <span>{formatLKR(target.bill.totalAmountLkr)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>Payment ({target.bill.paymentMethod})</span>
              <span>{formatLKR(target.bill.tenderedLkr)}</span>
            </div>
            {target.bill.changeLkr > 0 && (
              <div className="flex justify-between gap-2">
                <span>Change</span>
                <span>{formatLKR(target.bill.changeLkr)}</span>
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          <div
            className={cn(
              "space-y-1",
              metaFontClass,
              dividerClass,
              dividerClass && "pb-2.5"
            )}
          >
            <div className="flex justify-between gap-2">
              <span>Purchase No:</span>
              <span className="font-bold">{target.bill.billNumber}</span>
            </div>
            {showDateTime && (
              <div className="flex justify-between gap-2">
                <span>Date:</span>
                <span>{target.bill.createdAt}</span>
              </div>
            )}
            {showPartyDetails && (
              <div className="flex justify-between gap-2">
                <span>Supplier:</span>
                <span className="text-right">
                  {target.bill.supplierName} ({target.bill.supplierCode})
                </span>
              </div>
            )}
            {showCashierOrRef && target.bill.reference && (
              <div className="flex justify-between gap-2">
                <span>Reference:</span>
                <span className="text-right">{target.bill.reference}</span>
              </div>
            )}
          </div>

          <div
            className={cn(
              "space-y-1",
              metaFontClass,
              dividerClass,
              dividerClass && "pb-2.5"
            )}
          >
            <div className="flex justify-between gap-2 font-semibold">
              <span>Material</span>
              <span>{target.bill.materialName}</span>
            </div>
            {showWeightBreakdown && (
              <>
                <div className="flex justify-between gap-2">
                  <span>Gross weight</span>
                  <span>{target.bill.grossWeightKg} kg</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Tare weight</span>
                  <span>{target.bill.tareWeightKg} kg</span>
                </div>
              </>
            )}
            <div className="flex justify-between gap-2 font-bold">
              <span>Net weight</span>
              <span>{target.bill.netWeightKg} kg</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>Rate / KG</span>
              <span>{formatLKR(target.bill.ratePerKg)}</span>
            </div>
            <div className="flex justify-between gap-2 text-sm font-bold pt-1">
              <span>PAYABLE ({target.bill.paymentMethod})</span>
              <span>{formatLKR(target.bill.totalAmountLkr)}</span>
            </div>
          </div>
        </>
      )}

      {showBarcode && (
        <div className="pt-1">
          <Code128Barcode value={target.bill.billNumber} height={34} />
        </div>
      )}

      {showSignatureLine && (
        <div className="pt-4 grid grid-cols-2 gap-4 text-[10px] text-ink-secondary">
          <div className="border-t border-border pt-1 text-center">
            {target.kind === "purchase" ? "Seller / Supplier" : "Customer"}
          </div>
          <div className="border-t border-border pt-1 text-center">
            Authorized Sign
          </div>
        </div>
      )}

      {/* Customizable Footer */}
      {footerLines.length > 0 && (
        <div
          className={cn(
            isLeftAligned ? "text-left" : "text-center",
            "text-[10px] text-ink-muted pt-1 space-y-0.5"
          )}
        >
          {footerLines.map((line, index) => (
            <div key={index} className={index === 0 ? "font-medium text-ink-secondary" : ""}>
              {line}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
