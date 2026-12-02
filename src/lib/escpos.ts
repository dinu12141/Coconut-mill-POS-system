import type { HardwareSettings, PurchaseBill, SaleBill } from "@/types/system";
import { formatLiters, formatLKR } from "./utils";

/**
 * Triggers browser print while isolating ONLY the target receipt or label area via @media print CSS
 * and removing default browser page header/footer margins for clean thermal roll output.
 */
export function triggerIsolatedPrint(mode: "receipt" | "label"): void {
  const cls = mode === "receipt" ? "printing-receipt" : "printing-label";
  const pageStyleId = "thermal-print-page-style";
  let pageStyle = document.getElementById(pageStyleId) as HTMLStyleElement | null;
  if (!pageStyle) {
    pageStyle = document.createElement("style");
    pageStyle.id = pageStyleId;
    pageStyle.textContent = "@media print { @page { margin: 0; } }";
    document.head.appendChild(pageStyle);
  }

  document.body.classList.add(cls);
  const cleanup = () => {
    document.body.classList.remove(cls);
    const existing = document.getElementById(pageStyleId);
    if (existing) existing.remove();
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);
  window.print();
  // Safety fallback if afterprint doesn't fire
  setTimeout(cleanup, 1200);
}

/**
 * Builds standard ESC/POS text & byte payload (ESC @ init, bold, Code 128 GS k, GS V cut)
 * for 80 mm / 58 mm thermal POS printers, honoring customizable header and footer format settings.
 */
export function buildEscPosPayload(
  target:
    | { kind: "sale"; bill: SaleBill; isReprint: boolean }
    | { kind: "purchase"; bill: PurchaseBill; isReprint: boolean },
  hardware: HardwareSettings
): { previewText: string; bytes: Uint8Array } {
  const cols = hardware.printerWidth === "58 mm Thermal" ? 32 : 42;
  const divChar = hardware.billDividerStyle === "solid" ? "=" : "-";
  const divider = hardware.billDividerStyle === "none" ? "" : divChar.repeat(cols);
  const pushDivider = (arr: string[]) => {
    if (divider) arr.push(divider);
  };
  const padRow = (left: string, right: string) => {
    const gap = Math.max(1, cols - left.length - right.length);
    return `${left}${" ".repeat(gap)}${right}`;
  };
  const formatHeaderLine = (text: string) => {
    const clean = text.trim();
    if (!clean) return "";
    if (hardware.receiptHeaderAlign === "left" || clean.length >= cols) return clean;
    const pad = Math.floor((cols - clean.length) / 2);
    return `${" ".repeat(pad)}${clean}`;
  };

  const lines: string[] = [];
  const shopTitle = (hardware.shopName || "Ceylon Oil Mill").trim().toUpperCase();
  lines.push(formatHeaderLine(shopTitle));

  if (hardware.receiptHeaderTagline?.trim()) {
    lines.push(formatHeaderLine(hardware.receiptHeaderTagline));
  }
  if (hardware.showHeaderContact ?? true) {
    if (hardware.shopAddress?.trim()) {
      lines.push(formatHeaderLine(hardware.shopAddress));
    }
    if (hardware.shopPhone?.trim()) {
      lines.push(formatHeaderLine(`Tel: ${hardware.shopPhone.trim()}`));
    }
  }
  if (hardware.receiptHeaderExtra?.trim()) {
    lines.push(formatHeaderLine(hardware.receiptHeaderExtra));
  }
  if (hardware.showBillTitle ?? true) {
    const title =
      target.kind === "sale"
        ? hardware.saleBillTitle || "SALES RECEIPT"
        : hardware.purchaseBillTitle || "COCONUT PURCHASE BILL";
    if (title.trim()) {
      lines.push(formatHeaderLine(`[ ${title.trim().toUpperCase()} ]`));
    }
  }
  if (target.isReprint) {
    lines.push(formatHeaderLine("[ REPRINT COPY ]"));
  }
  if (target.bill.status === "Cancelled") {
    lines.push(formatHeaderLine("[ CANCELLED / VOID ]"));
  }
  pushDivider(lines);

  const showDate = hardware.showDateTime ?? true;
  const showParty = hardware.showPartyDetails ?? true;
  const showCashierOrRef = hardware.showCashierOrRef ?? true;

  if (target.kind === "sale") {
    const b = target.bill;
    lines.push(padRow("Bill:", b.billNumber));
    if (showDate) lines.push(padRow("Date:", b.createdAt));
    if (showParty) lines.push(padRow("Customer:", b.customerLabel));
    if (showCashierOrRef) lines.push(padRow("Cashier:", b.cashierName));
    pushDivider(lines);
    for (const item of b.items) {
      lines.push(padRow(`Coconut Oil ${item.sizeLabel}`, formatLKR(item.lineTotalLkr)));
      lines.push(`  ${item.qty} x ${formatLKR(item.unitPriceLkr)}`);
    }
    pushDivider(lines);
    lines.push(padRow("Bottles / Vol", `${b.totalBottles} (${formatLiters(b.totalLiters)})`));
    if ((b.discountLkr ?? 0) > 0) {
      lines.push(padRow("Subtotal", formatLKR(b.subtotalLkr ?? b.totalAmountLkr + (b.discountLkr ?? 0))));
      lines.push(padRow("Discount", `-${formatLKR(b.discountLkr ?? 0)}`));
    }
    lines.push(padRow("TOTAL", formatLKR(b.totalAmountLkr)));
    lines.push(padRow(`Paid (${b.paymentMethod})`, formatLKR(b.tenderedLkr)));
    if (b.changeLkr > 0) {
      lines.push(padRow("Change", formatLKR(b.changeLkr)));
    }
  } else {
    const p = target.bill;
    lines.push(padRow("Purchase:", p.billNumber));
    if (showDate) lines.push(padRow("Date:", p.createdAt));
    if (showParty) lines.push(padRow("Supplier:", `${p.supplierName} (${p.supplierCode})`));
    if (showCashierOrRef) lines.push(padRow("Reference:", p.reference));
    lines.push(padRow("Material:", p.materialName));
    pushDivider(lines);
    if (hardware.showWeightBreakdown ?? true) {
      lines.push(padRow("Gross weight", `${p.grossWeightKg} kg`));
      lines.push(padRow("Tare weight", `${p.tareWeightKg} kg`));
    }
    lines.push(padRow("Net weight", `${p.netWeightKg} kg`));
    lines.push(padRow("Rate / KG", formatLKR(p.ratePerKg)));
    pushDivider(lines);
    lines.push(padRow(`PAYABLE (${p.paymentMethod})`, formatLKR(p.totalAmountLkr)));
  }

  if (hardware.showSignatureLine) {
    pushDivider(lines);
    lines.push("");
    lines.push(
      target.kind === "purchase"
        ? padRow("Seller Sign: _______", "Auth Sign: _______")
        : "Authorized Sign: ___________________"
    );
  }

  pushDivider(lines);
  if (hardware.receiptFooterLine1?.trim()) {
    lines.push(formatHeaderLine(hardware.receiptFooterLine1));
  }
  if (hardware.receiptFooterLine2?.trim()) {
    lines.push(formatHeaderLine(hardware.receiptFooterLine2));
  }
  if (hardware.receiptFooterLine3?.trim()) {
    lines.push(formatHeaderLine(hardware.receiptFooterLine3));
  }

  const previewText = lines.join("\n");
  const encoder = new TextEncoder();
  const bodyBytes = encoder.encode(`${previewText}\n\n\n`);
  const escInit = new Uint8Array([0x1b, 0x40]); // ESC @
  const gsCut = new Uint8Array([0x1d, 0x56, 0x42, 0x00]); // GS V B 0

  const bytes = new Uint8Array(escInit.length + bodyBytes.length + gsCut.length);
  bytes.set(escInit, 0);
  bytes.set(bodyBytes, escInit.length);
  bytes.set(gsCut, escInit.length + bodyBytes.length);

  return { previewText, bytes };
}
