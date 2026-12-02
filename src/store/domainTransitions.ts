import {
  calcWeightedAvgCost,
  calculateBottlingMetrics,
  calculateProductionMetrics,
  calculateProportionalRefundLkr,
  calculatePurchaseTotals,
  calculateRawSaleTotals,
  calculateSaleTotals,
  kgToGrams,
  litersToMl,
  lkrToCents,
  roundCurrencyLkr,
  roundWeightKg,
} from "@/lib/accounting";
import { hasPermission } from "@/lib/rbac";
import {
  sanitizeText,
  validateBarcode,
  validateNonNegativeNumber,
  validatePhone,
  validatePositiveInt,
  validatePositiveNumber,
  validateRequiredText,
} from "@/lib/validation";
import type {
  BottleProduct,
  MaterialId,
  MillState,
  PayrollRecord,
  PurchaseBill,
  RawMaterialSale,
  SaleBill,
} from "@/types/system";

export interface TransitionContext {
  user: string;
  role: MillState["role"];
  timestamp: string;
  todayDate: string;
  isOffline: boolean;
  uid: (prefix: string) => string;
}

export type TransitionResult<T = undefined> =
  | { ok: true; nextState: MillState; data?: T }
  | { ok: false; error: string };

function formatCurrencyText(amount: number): string {
  return `Rs. ${Math.round(amount).toLocaleString("en-LK")}`;
}

export function applyCompleteSale(
  prev: MillState,
  input: {
    clientTxnId?: string;
    items: Array<{ productId: string; qty: number }>;
    customerLabel: string;
    paymentMethod: "Cash" | "Card" | "Bank Transfer";
    tenderedLkr: number;
    discountLkr?: number;
  },
  ctx: TransitionContext
): TransitionResult<SaleBill> {
  if (
    input.clientTxnId &&
    prev.salesBills.some((b) => b.clientTxnId === input.clientTxnId)
  ) {
    return { ok: false, error: "Sale already posted (single-post protection active)." };
  }

  if (input.items.length === 0) {
    return { ok: false, error: "Bill is empty. Add at least one bottle." };
  }

  // Merge duplicate line items for the same productId before validating stock
  const mergedMap = new Map<string, number>();
  for (const line of input.items) {
    if (!Number.isInteger(line.qty) || line.qty <= 0 || line.qty > 10_000) {
      return { ok: false, error: "Each line quantity must be a whole number (1–10,000)." };
    }
    mergedMap.set(line.productId, (mergedMap.get(line.productId) ?? 0) + line.qty);
  }

  const calcInputs = [];
  let totalRequestedMl = 0;
  for (const [productId, qty] of mergedMap.entries()) {
    const product = prev.products.find((p) => p.id === productId);
    if (!product) {
      return { ok: false, error: "Selected product no longer exists." };
    }
    const qtyCheck = validatePositiveInt(product.sizeLabel, qty, 10_000);
    if (!qtyCheck.ok) {
      return { ok: false, error: qtyCheck.error ?? "Invalid quantity." };
    }
    totalRequestedMl += qtyCheck.value! * litersToMl(product.litersPerBottle);
    const derivedUnitCost =
      prev.bulkOilCostPerLiterLkr > 0
        ? roundCurrencyLkr(product.litersPerBottle * prev.bulkOilCostPerLiterLkr)
        : product.costPerBottleLkr;
    calcInputs.push({
      productId: product.id,
      sizeLabel: product.sizeLabel,
      barcode: product.barcode,
      litersPerBottle: product.litersPerBottle,
      qty: qtyCheck.value!,
      unitPriceLkr: product.priceLkr,
      unitCostLkr: derivedUnitCost,
    });
  }

  const availableBulkMl = litersToMl(prev.bulkOilL);
  if (totalRequestedMl > availableBulkMl) {
    return {
      ok: false,
      error: `Insufficient bulk oil stock: requires ${(totalRequestedMl / 1000).toFixed(2)} L, but only ${prev.bulkOilL.toFixed(2)} L available.`,
    };
  }

  const discountInput = input.discountLkr ?? 0;
  const calc = calculateSaleTotals(calcInputs, discountInput);
  if (
    !calc.ok ||
    !calc.items ||
    calc.totalAmountLkr === undefined ||
    calc.subtotalLkr === undefined ||
    calc.discountLkr === undefined ||
    calc.totalCogsLkr === undefined ||
    calc.totalBottles === undefined ||
    calc.totalLiters === undefined
  ) {
    return { ok: false, error: calc.error ?? "Invalid sale calculation." };
  }

  if (input.paymentMethod === "Cash") {
    const tenderedCheck = validateNonNegativeNumber(
      "Tendered amount",
      input.tenderedLkr,
      50_000_000
    );
    if (!tenderedCheck.ok) {
      return { ok: false, error: tenderedCheck.error ?? "Invalid tendered cash." };
    }
    const cleanTendered = roundCurrencyLkr(tenderedCheck.value!);
    if (cleanTendered < calc.totalAmountLkr) {
      return { ok: false, error: "Tendered cash cannot be less than total payable." };
    }
  }

  const cleanCustomer = sanitizeText(input.customerLabel, 60) || "Walk-in";
  const billNumber = `SALE-${String(prev.nextSaleSeq).padStart(5, "0")}`;
  const cleanTendered =
    input.paymentMethod === "Cash"
      ? roundCurrencyLkr(input.tenderedLkr)
      : calc.totalAmountLkr;
  const changeLkr =
    input.paymentMethod === "Cash" ? Math.max(0, cleanTendered - calc.totalAmountLkr) : 0;

  const newBill: SaleBill = {
    id: ctx.uid("sale"),
    clientTxnId: input.clientTxnId,
    billNumber,
    customerLabel: cleanCustomer,
    items: calc.items,
    totalBottles: calc.totalBottles,
    totalLiters: calc.totalLiters,
    subtotalLkr: calc.subtotalLkr,
    discountLkr: calc.discountLkr,
    totalAmountLkr: calc.totalAmountLkr,
    totalRefundedLkr: 0,
    totalCogsLkr: calc.totalCogsLkr,
    paymentMethod: input.paymentMethod,
    tenderedLkr: cleanTendered,
    changeLkr,
    status: "Completed",
    reprintCount: 0,
    cashierName: ctx.user,
    createdAt: ctx.timestamp,
  };

  const nextBulkOilL = Number(
    ((availableBulkMl - totalRequestedMl) / 1000).toFixed(2)
  );

  const nextState: MillState = {
    ...prev,
    bulkOilL: nextBulkOilL,
    salesBills: [newBill, ...prev.salesBills],
    stockLedger: [
      {
        id: ctx.uid("sl"),
        type: "finished_goods_sale",
        description: `${billNumber} · ${calc.totalBottles} bottles (${calc.totalLiters.toFixed(2)} L from bulk)`,
        bulkDeltaL: -calc.totalLiters,
        packedDeltaL: 0,
        bottlesDelta: -calc.totalBottles,
        reason: "Completed POS bottle sale (deducted from bulk oil)",
        user: ctx.user,
        timestamp: ctx.timestamp,
      },
      ...prev.stockLedger,
    ],
    cashEntries:
      input.paymentMethod === "Cash" && calc.totalAmountLkr > 0
        ? [
            {
              id: ctx.uid("cash"),
              type: "inflow",
              source: "Cash Sale",
              description: `${billNumber} · ${cleanCustomer} (${calc.totalBottles} bottles)`,
              amountLkr: calc.totalAmountLkr,
              user: ctx.user,
              timestamp: ctx.timestamp,
            },
            ...prev.cashEntries,
          ]
        : prev.cashEntries,
    syncOutbox: [
      {
        id: ctx.uid("sync"),
        clientTxnId: input.clientTxnId ?? newBill.id,
        entityType: "sale",
        summary: `${billNumber} · ${formatCurrencyText(calc.totalAmountLkr)}`,
        status: ctx.isOffline ? "pending" : "synced",
        createdAt: ctx.timestamp,
        syncedAt: ctx.isOffline ? undefined : ctx.timestamp,
      },
      ...(prev.syncOutbox ?? []),
    ],
    auditLogs: [
      {
        id: ctx.uid("aud"),
        action: "SALE_COMPLETED",
        txnId: newBill.id,
        txnType: "SALE",
        detail: `${billNumber} posted for Rs. ${calc.totalAmountLkr.toLocaleString()}${calc.discountLkr > 0 ? ` (after Rs. ${calc.discountLkr.toLocaleString()} discount)` : ""} (${input.paymentMethod}${ctx.isOffline ? ", queued offline" : ""}).`,
        previousValues: { productsCounted: calc.items.length },
        updatedValues: {
          billNumber,
          subtotalLkr: calc.subtotalLkr,
          discountLkr: calc.discountLkr,
          totalAmountLkr: calc.totalAmountLkr,
          totalBottles: calc.totalBottles,
        },
        user: ctx.user,
        role: ctx.role,
        timestamp: ctx.timestamp,
      },
      ...prev.auditLogs,
    ],
    nextSaleSeq: prev.nextSaleSeq + 1,
  };

  return { ok: true, nextState, data: newBill };
}

export function applyProcessSaleReturn(
  prev: MillState,
  input: {
    clientTxnId?: string;
    saleId: string;
    productId: string;
    qtyToReturn: number;
    refundMethod: "Cash" | "Store Credit";
    reason: string;
  },
  ctx: TransitionContext
): TransitionResult {
  const bill = prev.salesBills.find((b) => b.id === input.saleId);
  if (!bill) return { ok: false, error: "Sale bill not found." };
  if (bill.status === "Cancelled") {
    return { ok: false, error: "Cannot return items on an already cancelled bill." };
  }

  const line = bill.items.find((i) => i.productId === input.productId);
  if (!line) return { ok: false, error: "Product not on this bill." };

  const remainingReturnable = line.qty - line.returnedQty;
  if (remainingReturnable <= 0) {
    return { ok: false, error: "All units of this item have already been returned." };
  }

  const qtyCheck = validatePositiveInt("Return quantity", input.qtyToReturn, remainingReturnable);
  if (!qtyCheck.ok || qtyCheck.value! > remainingReturnable) {
    return {
      ok: false,
      error: `Return quantity must be a whole number between 1 and ${remainingReturnable}.`,
    };
  }

  const reasonCheck = validateRequiredText("Return reason", input.reason, 3, 140);
  if (!reasonCheck.ok) {
    return { ok: false, error: reasonCheck.error ?? "Return reason is required." };
  }

  const cleanQty = qtyCheck.value!;
  const cleanReason = reasonCheck.value!;
  const refundAmountLkr = calculateProportionalRefundLkr(bill, line, cleanQty);
  const litersRestored = Number(
    ((cleanQty * litersToMl(line.litersPerBottle)) / 1000).toFixed(2)
  );
  const retId = ctx.uid("ret");

  const updatedBills = prev.salesBills.map((b) => {
    if (b.id !== input.saleId) return b;
    const nextItems = b.items.map((item) =>
      item.productId === input.productId
        ? { ...item, returnedQty: item.returnedQty + cleanQty }
        : item
    );
    const allReturned = nextItems.every((i) => i.returnedQty >= i.qty);
    return {
      ...b,
      items: nextItems,
      totalRefundedLkr: (b.totalRefundedLkr ?? 0) + refundAmountLkr,
      status: allReturned ? ("Returned" as const) : ("Partial Return" as const),
    };
  });

  const nextBulkOilL = Number(
    ((litersToMl(prev.bulkOilL) + cleanQty * litersToMl(line.litersPerBottle)) / 1000).toFixed(2)
  );

  const nextCash =
    input.refundMethod === "Cash" && refundAmountLkr > 0
      ? [
          {
            id: ctx.uid("cash"),
            type: "outflow" as const,
            source: "Sale Refund" as const,
            description: `Return on ${bill.billNumber} · ${cleanQty} × ${line.sizeLabel}`,
            amountLkr: refundAmountLkr,
            user: ctx.user,
            timestamp: ctx.timestamp,
          },
          ...prev.cashEntries,
        ]
      : prev.cashEntries;

  const nextState: MillState = {
    ...prev,
    bulkOilL: nextBulkOilL,
    salesBills: updatedBills,
    saleReturns: [
      {
        id: retId,
        saleId: input.saleId,
        billNumber: bill.billNumber,
        productId: input.productId,
        sizeLabel: line.sizeLabel,
        qtyReturned: cleanQty,
        refundAmountLkr,
        refundMethod: input.refundMethod,
        reason: cleanReason,
        processedBy: ctx.user,
        createdAt: ctx.timestamp,
      },
      ...prev.saleReturns,
    ],
    stockLedger: [
      {
        id: ctx.uid("sl"),
        type: "sale_return",
        description: `Return ${bill.billNumber} · +${cleanQty} × ${line.sizeLabel} (+${litersRestored.toFixed(2)} L to bulk)`,
        bulkDeltaL: litersRestored,
        packedDeltaL: 0,
        bottlesDelta: cleanQty,
        reason: cleanReason,
        user: ctx.user,
        timestamp: ctx.timestamp,
      },
      ...prev.stockLedger,
    ],
    cashEntries: nextCash,
    syncOutbox: [
      {
        id: ctx.uid("sync"),
        clientTxnId: input.clientTxnId ?? retId,
        entityType: "return",
        summary: `Return ${bill.billNumber} · ${cleanQty} × ${line.sizeLabel}`,
        status: ctx.isOffline ? "pending" : "synced",
        createdAt: ctx.timestamp,
        syncedAt: ctx.isOffline ? undefined : ctx.timestamp,
      },
      ...(prev.syncOutbox ?? []),
    ],
    auditLogs: [
      {
        id: ctx.uid("aud"),
        action: "SALE_RETURN",
        txnId: retId,
        txnType: "SALE_RETURN",
        detail: `Returned ${cleanQty} × ${line.sizeLabel} on ${bill.billNumber} (${input.refundMethod} Rs. ${refundAmountLkr.toLocaleString()}).`,
        reason: cleanReason,
        previousValues: { returnedQty: line.returnedQty, status: bill.status },
        updatedValues: {
          returnedQty: line.returnedQty + cleanQty,
          refundAmountLkr,
        },
        user: ctx.user,
        role: ctx.role,
        timestamp: ctx.timestamp,
      },
      ...prev.auditLogs,
    ],
  };

  return { ok: true, nextState };
}

export function applyCancelSale(
  prev: MillState,
  input: {
    clientTxnId?: string;
    saleId: string;
    reason: string;
  },
  ctx: TransitionContext
): TransitionResult {
  const bill = prev.salesBills.find((b) => b.id === input.saleId);
  if (!bill) return { ok: false, error: "Sale bill not found." };
  if (bill.status === "Cancelled") {
    return { ok: false, error: `${bill.billNumber} is already cancelled.` };
  }
  if (bill.status === "Returned") {
    return { ok: false, error: `${bill.billNumber} was already fully returned.` };
  }

  const reasonCheck = validateRequiredText("Cancellation reason", input.reason, 3, 140);
  if (!reasonCheck.ok) {
    return { ok: false, error: reasonCheck.error ?? "Cancellation reason is required." };
  }
  const cleanReason = reasonCheck.value!;

  // Calculate remaining unreturned bottles and net cash to reverse
  let bottlesRestored = 0;
  let mlRestored = 0;
  const restoreByProduct = new Map<string, number>();

  for (const item of bill.items) {
    const remainingQty = Math.max(0, item.qty - item.returnedQty);
    if (remainingQty > 0) {
      bottlesRestored += remainingQty;
      mlRestored += remainingQty * litersToMl(item.litersPerBottle);
      restoreByProduct.set(
        item.productId,
        (restoreByProduct.get(item.productId) ?? 0) + remainingQty
      );
    }
  }

  const litersRestored = Number((mlRestored / 1000).toFixed(2));
  const alreadyRefunded = bill.totalRefundedLkr ?? 0;
  const remainingCashToReverse = Math.max(0, bill.totalAmountLkr - alreadyRefunded);

  const nextBulkOilL = Number(
    ((litersToMl(prev.bulkOilL) + mlRestored) / 1000).toFixed(2)
  );

  const updatedBills = prev.salesBills.map((b) =>
    b.id === input.saleId
      ? {
          ...b,
          status: "Cancelled" as const,
          cancelledAt: ctx.timestamp,
          cancelledBy: ctx.user,
          cancellationReason: cleanReason,
        }
      : b
  );

  const nextCash =
    bill.paymentMethod === "Cash" && remainingCashToReverse > 0
      ? [
          {
            id: ctx.uid("cash"),
            type: "outflow" as const,
            source: "Sale Cancellation" as const,
            description: `Voided ${bill.billNumber} (${cleanReason})`,
            amountLkr: remainingCashToReverse,
            user: ctx.user,
            timestamp: ctx.timestamp,
          },
          ...prev.cashEntries,
        ]
      : prev.cashEntries;

  const nextLedger =
    bottlesRestored > 0
      ? [
          {
            id: ctx.uid("sl"),
            type: "sale_cancellation" as const,
            description: `Voided ${bill.billNumber} · +${bottlesRestored} bottles (+${litersRestored.toFixed(2)} L to bulk)`,
            bulkDeltaL: litersRestored,
            packedDeltaL: 0,
            bottlesDelta: bottlesRestored,
            reason: cleanReason,
            user: ctx.user,
            timestamp: ctx.timestamp,
          },
          ...prev.stockLedger,
        ]
      : prev.stockLedger;

  const nextState: MillState = {
    ...prev,
    bulkOilL: nextBulkOilL,
    salesBills: updatedBills,
    stockLedger: nextLedger,
    cashEntries: nextCash,
    syncOutbox: [
      {
        id: ctx.uid("sync"),
        clientTxnId: input.clientTxnId ?? `void-sale-${bill.id}`,
        entityType: "return",
        summary: `Voided ${bill.billNumber} · ${formatCurrencyText(remainingCashToReverse)}`,
        status: ctx.isOffline ? "pending" : "synced",
        createdAt: ctx.timestamp,
        syncedAt: ctx.isOffline ? undefined : ctx.timestamp,
      },
      ...(prev.syncOutbox ?? []),
    ],
    auditLogs: [
      {
        id: ctx.uid("aud"),
        action: "SALE_CANCELLED",
        txnId: bill.id,
        txnType: "SALE_CANCELLATION",
        detail: `Cancelled ${bill.billNumber}: restored ${bottlesRestored} bottles (${litersRestored.toFixed(2)} L), reversed ${bill.paymentMethod} Rs. ${remainingCashToReverse.toLocaleString()}.`,
        reason: cleanReason,
        previousValues: { status: bill.status, totalAmountLkr: bill.totalAmountLkr },
        updatedValues: {
          status: "Cancelled",
          bottlesRestored,
          cashReversedLkr: bill.paymentMethod === "Cash" ? remainingCashToReverse : 0,
        },
        user: ctx.user,
        role: ctx.role,
        timestamp: ctx.timestamp,
      },
      ...prev.auditLogs,
    ],
  };

  return { ok: true, nextState };
}

export function applyConfirmPurchase(
  prev: MillState,
  input: {
    clientTxnId?: string;
    supplierId?: string;
    walkInSupplierName?: string;
    materialId: MaterialId;
    grossWeightKg: number;
    tareWeightKg: number;
    ratePerKg: number;
    paymentMethod: "Cash" | "Credit";
    reference: string;
  },
  ctx: TransitionContext
): TransitionResult<PurchaseBill> {
  if (
    input.clientTxnId &&
    prev.purchaseBills.some((b) => b.clientTxnId === input.clientTxnId)
  ) {
    return {
      ok: false,
      error: "Purchase bill already posted (duplicate prevented).",
    };
  }

  const grossCheck = validatePositiveNumber("Gross weight", input.grossWeightKg, 100_000);
  if (!grossCheck.ok) return { ok: false, error: grossCheck.error! };

  const tareCheck = validateNonNegativeNumber(
    "Tare weight",
    input.tareWeightKg,
    grossCheck.value!
  );
  if (!tareCheck.ok) return { ok: false, error: tareCheck.error! };

  const rateCheck = validatePositiveNumber("Rate per KG", input.ratePerKg, 50_000);
  if (!rateCheck.ok) return { ok: false, error: rateCheck.error! };

  const calc = calculatePurchaseTotals(
    grossCheck.value!,
    tareCheck.value!,
    rateCheck.value!
  );
  if (
    !calc.ok ||
    calc.netWeightKg === undefined ||
    calc.totalAmountLkr === undefined ||
    calc.grossWeightKg === undefined ||
    calc.tareWeightKg === undefined
  ) {
    return { ok: false, error: calc.error ?? "Invalid purchase weights/rate." };
  }

  const material = prev.rawMaterials.find((m) => m.id === input.materialId);
  if (!material) return { ok: false, error: "Select a valid material." };

  if (
    Math.abs(rateCheck.value! - material.currentRatePerKg) > 0.01 &&
    !hasPermission(ctx.role, "purchase:override-rate")
  ) {
    return {
      ok: false,
      error: "Only Admin or Manager roles can override the daily purchase rate.",
    };
  }

  const existingSupplier = input.supplierId
    ? prev.suppliers.find((s) => s.id === input.supplierId)
    : undefined;
  const walkInName = input.walkInSupplierName
    ? sanitizeText(input.walkInSupplierName, 60)
    : "";

  if (!existingSupplier && walkInName.length < 2) {
    return {
      ok: false,
      error: "Select a supplier or enter the coconut seller's name (min 2 chars).",
    };
  }

  const cleanReference = sanitizeText(input.reference, 80) || "Delivery at mill";
  const billNumber = `PUR-${String(prev.nextPurchaseSeq).padStart(4, "0")}`;

  const autoCreatedSupplier =
    !existingSupplier && walkInName && input.paymentMethod === "Credit"
      ? {
          id: ctx.uid("sup"),
          code: `SUP-${String(prev.suppliers.length + 1).padStart(3, "0")}`,
          name: walkInName,
          phone: "—",
          village: "Walk-in",
          payableBalanceLkr: calc.totalAmountLkr,
        }
      : null;

  const resolvedSupplierId =
    existingSupplier?.id ?? autoCreatedSupplier?.id ?? "walk-in";
  const resolvedSupplierName = existingSupplier?.name ?? walkInName;
  const resolvedSupplierCode =
    existingSupplier?.code ?? autoCreatedSupplier?.code ?? "WALK-IN";

  const newBill: PurchaseBill = {
    id: ctx.uid("pur"),
    clientTxnId: input.clientTxnId,
    billNumber,
    supplierId: resolvedSupplierId,
    supplierName: resolvedSupplierName,
    supplierCode: resolvedSupplierCode,
    materialId: material.id,
    materialName: material.name,
    grossWeightKg: calc.grossWeightKg,
    tareWeightKg: calc.tareWeightKg,
    netWeightKg: calc.netWeightKg,
    ratePerKg: rateCheck.value!,
    totalAmountLkr: calc.totalAmountLkr,
    paymentMethod: input.paymentMethod,
    reference: cleanReference,
    status: "Completed",
    createdBy: ctx.user,
    createdAt: ctx.timestamp,
  };

  const nextStock = roundWeightKg(material.stockKg + calc.netWeightKg);
  const nextAvg = calcWeightedAvgCost(
    material.stockKg,
    material.avgCostPerKg ?? material.currentRatePerKg,
    calc.netWeightKg,
    rateCheck.value!,
    1000,
    2
  );

  const nextState: MillState = {
    ...prev,
    rawMaterials: prev.rawMaterials.map((m) =>
      m.id !== input.materialId
        ? m
        : {
            ...m,
            stockKg: nextStock,
            avgCostPerKg: nextAvg,
            receivedTodayKg: roundWeightKg(m.receivedTodayKg + calc.netWeightKg!),
          }
    ),
    suppliers: autoCreatedSupplier
      ? [...prev.suppliers, autoCreatedSupplier]
      : input.paymentMethod === "Credit" && existingSupplier
        ? prev.suppliers.map((s) =>
            s.id === existingSupplier.id
              ? { ...s, payableBalanceLkr: s.payableBalanceLkr + calc.totalAmountLkr! }
              : s
          )
        : prev.suppliers,
    purchaseBills: [newBill, ...prev.purchaseBills],
    syncOutbox: [
      {
        id: ctx.uid("sync"),
        clientTxnId: input.clientTxnId ?? newBill.id,
        entityType: "purchase",
        summary: `${billNumber} · ${calc.netWeightKg} kg ${material.name}`,
        status: ctx.isOffline ? "pending" : "synced",
        createdAt: ctx.timestamp,
        syncedAt: ctx.isOffline ? undefined : ctx.timestamp,
      },
      ...(prev.syncOutbox ?? []),
    ],
    cashEntries:
      input.paymentMethod === "Cash"
        ? [
            {
              id: ctx.uid("cash"),
              type: "outflow",
              source: "Coconut Purchase",
              description: `${billNumber} · ${resolvedSupplierName} (${calc.netWeightKg} kg ${material.name})`,
              amountLkr: calc.totalAmountLkr,
              user: ctx.user,
              timestamp: ctx.timestamp,
            },
            ...prev.cashEntries,
          ]
        : prev.cashEntries,
    auditLogs: [
      {
        id: ctx.uid("aud"),
        action: "PURCHASE_CONFIRMED",
        txnId: newBill.id,
        txnType: "PURCHASE",
        detail: `${billNumber} · ${calc.netWeightKg} kg ${material.name} from ${resolvedSupplierName} (${input.paymentMethod} Rs. ${calc.totalAmountLkr.toLocaleString()}).`,
        previousValues: { stockKg: material.stockKg },
        updatedValues: {
          billNumber,
          netWeightKg: calc.netWeightKg,
          totalAmountLkr: calc.totalAmountLkr,
          stockKg: nextStock,
        },
        user: ctx.user,
        role: ctx.role,
        timestamp: ctx.timestamp,
      },
      ...prev.auditLogs,
    ],
    nextPurchaseSeq: prev.nextPurchaseSeq + 1,
  };

  return { ok: true, nextState, data: newBill };
}

export function applyCancelPurchase(
  prev: MillState,
  input: {
    clientTxnId?: string;
    purchaseId: string;
    reason: string;
  },
  ctx: TransitionContext
): TransitionResult {
  const bill = prev.purchaseBills.find((b) => b.id === input.purchaseId);
  if (!bill) return { ok: false, error: "Purchase bill not found." };
  if (bill.status === "Cancelled") {
    return { ok: false, error: `${bill.billNumber} is already cancelled.` };
  }

  const reasonCheck = validateRequiredText("Cancellation reason", input.reason, 3, 140);
  if (!reasonCheck.ok) {
    return { ok: false, error: reasonCheck.error ?? "Cancellation reason is required." };
  }
  const cleanReason = reasonCheck.value!;

  const material = prev.rawMaterials.find((m) => m.id === bill.materialId);
  if (!material) return { ok: false, error: "Associated raw material not found." };

  // Prevent negative raw material stock if lot was already milled
  const availableG = kgToGrams(material.stockKg);
  const reverseG = kgToGrams(bill.netWeightKg);
  if (availableG < reverseG) {
    return {
      ok: false,
      error: `Cannot cancel ${bill.billNumber}: ${bill.netWeightKg} kg needed for reversal, but only ${material.stockKg} kg ${material.name} remains in stock.`,
    };
  }

  // Prevent negative supplier payable balance if credit invoice was already settled
  let targetSupplier =
    bill.paymentMethod === "Credit"
      ? prev.suppliers.find((s) => s.id === bill.supplierId)
      : undefined;

  if (bill.paymentMethod === "Credit") {
    if (!targetSupplier) {
      return { ok: false, error: "Supplier account missing for credit purchase reversal." };
    }
    if (targetSupplier.payableBalanceLkr < bill.totalAmountLkr) {
      return {
        ok: false,
        error: `Cannot cancel ${bill.billNumber}: supplier payable balance (Rs. ${targetSupplier.payableBalanceLkr.toLocaleString()}) is less than bill total (Rs. ${bill.totalAmountLkr.toLocaleString()}).`,
      };
    }
  }

  const remainingStockKg = roundWeightKg((availableG - reverseG) / 1000);
  const oldAvg = material.avgCostPerKg ?? material.currentRatePerKg;
  const oldTotalCents = Math.round((availableG * lkrToCents(oldAvg)) / 1000);
  const billTotalCents = lkrToCents(bill.totalAmountLkr);
  const nextAvg =
    remainingStockKg > 0 && oldTotalCents > billTotalCents
      ? Number(
          ((oldTotalCents - billTotalCents) / (remainingStockKg * 100)).toFixed(2)
        )
      : remainingStockKg === 0
        ? material.currentRatePerKg
        : oldAvg;

  const isSameDay = bill.createdAt.startsWith(ctx.todayDate);

  const nextState: MillState = {
    ...prev,
    rawMaterials: prev.rawMaterials.map((m) =>
      m.id !== bill.materialId
        ? m
        : {
            ...m,
            stockKg: remainingStockKg,
            avgCostPerKg: nextAvg,
            receivedTodayKg: isSameDay
              ? Math.max(0, roundWeightKg(m.receivedTodayKg - bill.netWeightKg))
              : m.receivedTodayKg,
          }
    ),
    suppliers:
      bill.paymentMethod === "Credit" && targetSupplier
        ? prev.suppliers.map((s) =>
            s.id === targetSupplier!.id
              ? { ...s, payableBalanceLkr: s.payableBalanceLkr - bill.totalAmountLkr }
              : s
          )
        : prev.suppliers,
    purchaseBills: prev.purchaseBills.map((p) =>
      p.id === bill.id
        ? {
            ...p,
            status: "Cancelled" as const,
            cancelledAt: ctx.timestamp,
            cancelledBy: ctx.user,
            cancellationReason: cleanReason,
          }
        : p
    ),
    cashEntries:
      bill.paymentMethod === "Cash"
        ? [
            {
              id: ctx.uid("cash"),
              type: "inflow",
              source: "Purchase Reversal",
              description: `Voided ${bill.billNumber} · ${bill.supplierName} (${cleanReason})`,
              amountLkr: bill.totalAmountLkr,
              user: ctx.user,
              timestamp: ctx.timestamp,
            },
            ...prev.cashEntries,
          ]
        : prev.cashEntries,
    syncOutbox: [
      {
        id: ctx.uid("sync"),
        clientTxnId: input.clientTxnId ?? `void-pur-${bill.id}`,
        entityType: "purchase",
        summary: `Voided ${bill.billNumber} · -${bill.netWeightKg} kg ${bill.materialName}`,
        status: ctx.isOffline ? "pending" : "synced",
        createdAt: ctx.timestamp,
        syncedAt: ctx.isOffline ? undefined : ctx.timestamp,
      },
      ...(prev.syncOutbox ?? []),
    ],
    auditLogs: [
      {
        id: ctx.uid("aud"),
        action: "PURCHASE_CANCELLED",
        txnId: bill.id,
        txnType: "PURCHASE_CANCELLATION",
        detail: `Cancelled ${bill.billNumber}: reversed ${bill.netWeightKg} kg ${bill.materialName} and ${bill.paymentMethod} Rs. ${bill.totalAmountLkr.toLocaleString()}.`,
        reason: cleanReason,
        previousValues: {
          status: bill.status ?? "Completed",
          stockKg: material.stockKg,
        },
        updatedValues: {
          status: "Cancelled",
          stockKg: remainingStockKg,
        },
        user: ctx.user,
        role: ctx.role,
        timestamp: ctx.timestamp,
      },
      ...prev.auditLogs,
    ],
  };

  return { ok: true, nextState };
}

export function applyProductionBatch(
  prev: MillState,
  input: {
    clientTxnId?: string;
    materialId: MaterialId;
    consumedKg: number;
    actualOilOutputL: number;
    byProductKg: number;
    byProductName: string;
    processingCostLkr: number;
    lossKg: number;
  },
  ctx: TransitionContext
): TransitionResult {
  const material = prev.rawMaterials.find((m) => m.id === input.materialId);
  if (!material) return { ok: false, error: "Select a valid raw material." };

  const consumedCheck = validatePositiveNumber("Consumed KG", input.consumedKg, 100_000);
  if (!consumedCheck.ok || kgToGrams(consumedCheck.value!) > kgToGrams(material.stockKg)) {
    return {
      ok: false,
      error: `Consumed KG must be > 0 and <= ${material.stockKg} kg available.`,
    };
  }

  const outputCheck = validatePositiveNumber(
    "Actual oil output (L)",
    input.actualOilOutputL,
    100_000
  );
  if (!outputCheck.ok) return { ok: false, error: outputCheck.error! };

  const byProdCheck = validateNonNegativeNumber("By-product KG", input.byProductKg, 100_000);
  if (!byProdCheck.ok) return { ok: false, error: byProdCheck.error! };

  const procCostCheck = validateNonNegativeNumber(
    "Processing cost",
    input.processingCostLkr,
    10_000_000
  );
  if (!procCostCheck.ok) return { ok: false, error: procCostCheck.error! };

  const lossCheck = validateNonNegativeNumber(
    "Process loss KG",
    input.lossKg,
    consumedCheck.value!
  );
  if (!lossCheck.ok) return { ok: false, error: lossCheck.error! };

  const metrics = calculateProductionMetrics({
    consumedKg: consumedCheck.value!,
    actualOilOutputL: outputCheck.value!,
    byProductKg: byProdCheck.value!,
    lossKg: lossCheck.value!,
    materialAvgCostPerKg: material.avgCostPerKg ?? material.currentRatePerKg,
    processingCostLkr: procCostCheck.value!,
    existingBulkOilL: prev.bulkOilL,
    existingBulkCostPerLiterLkr: prev.bulkOilCostPerLiterLkr,
  });

  if (
    !metrics.ok ||
    metrics.yieldPercent === undefined ||
    metrics.batchCostPerLiterLkr === undefined ||
    metrics.nextBulkOilL === undefined ||
    metrics.nextBulkCostPerLiterLkr === undefined
  ) {
    return { ok: false, error: metrics.error ?? "Invalid production batch." };
  }

  const cleanByProductName = sanitizeText(input.byProductName, 60) || "Coconut Poonac";
  const batchRef = `BATCH-2026-${String(prev.nextBatchSeq).padStart(3, "0")}`;
  const batId = ctx.uid("bat");
  const nextRawStock = roundWeightKg(material.stockKg - consumedCheck.value!);

  const nextState: MillState = {
    ...prev,
    bulkOilL: metrics.nextBulkOilL,
    bulkOilCostPerLiterLkr: metrics.nextBulkCostPerLiterLkr,
    rawMaterials: prev.rawMaterials.map((m) =>
      m.id === input.materialId ? { ...m, stockKg: nextRawStock } : m
    ),
    productionBatches: [
      {
        id: batId,
        batchRef,
        materialId: input.materialId,
        materialName: material.name,
        consumedKg: roundWeightKg(consumedCheck.value!),
        actualOilOutputL: Number(outputCheck.value!.toFixed(2)),
        byProductKg: roundWeightKg(byProdCheck.value!),
        byProductName: cleanByProductName,
        processingCostLkr: roundCurrencyLkr(procCostCheck.value!),
        lossKg: roundWeightKg(lossCheck.value!),
        yieldPercent: metrics.yieldPercent,
        costPerLiterLkr: metrics.batchCostPerLiterLkr,
        createdBy: ctx.user,
        createdAt: ctx.timestamp,
      },
      ...prev.productionBatches,
    ],
    stockLedger: [
      {
        id: ctx.uid("sl"),
        type: "production_output",
        description: `${batchRef} · +${outputCheck.value} L bulk oil from ${consumedCheck.value} kg ${material.name}`,
        bulkDeltaL: Number(outputCheck.value!.toFixed(2)),
        packedDeltaL: 0,
        bottlesDelta: 0,
        reason: `Actual yield ${metrics.yieldPercent}%`,
        user: ctx.user,
        timestamp: ctx.timestamp,
      },
      ...prev.stockLedger,
    ],
    syncOutbox: [
      {
        id: ctx.uid("sync"),
        clientTxnId: input.clientTxnId ?? batId,
        entityType: "production",
        summary: `${batchRef} · ${consumedCheck.value} kg -> ${outputCheck.value} L`,
        status: ctx.isOffline ? "pending" : "synced",
        createdAt: ctx.timestamp,
        syncedAt: ctx.isOffline ? undefined : ctx.timestamp,
      },
      ...(prev.syncOutbox ?? []),
    ],
    auditLogs: [
      {
        id: ctx.uid("aud"),
        action: "PRODUCTION_RECORDED",
        txnId: batId,
        txnType: "PRODUCTION",
        detail: `${batchRef} consumed ${consumedCheck.value} kg ${material.name} → ${outputCheck.value} L bulk oil (${metrics.yieldPercent}% yield).`,
        previousValues: { rawStockKg: material.stockKg, bulkOilL: prev.bulkOilL },
        updatedValues: {
          rawStockKg: nextRawStock,
          bulkOilL: metrics.nextBulkOilL,
          yieldPercent: metrics.yieldPercent,
        },
        user: ctx.user,
        role: ctx.role,
        timestamp: ctx.timestamp,
      },
      ...prev.auditLogs,
    ],
    nextBatchSeq: prev.nextBatchSeq + 1,
  };

  return { ok: true, nextState };
}

export function applyBottlingTransfer(
  prev: MillState,
  input: {
    clientTxnId?: string;
    productId: string;
    bottlesCount: number;
  },
  ctx: TransitionContext
): TransitionResult {
  const product = prev.products.find((p) => p.id === input.productId);
  if (!product) return { ok: false, error: "Select a valid bottle SKU." };

  const countCheck = validatePositiveInt("Bottle count", input.bottlesCount, 50_000);
  if (!countCheck.ok) return { ok: false, error: countCheck.error! };

  const calc = calculateBottlingMetrics({
    bottlesCount: countCheck.value!,
    litersPerBottle: product.litersPerBottle,
    availableBulkOilL: prev.bulkOilL,
    bulkCostPerLiterLkr: prev.bulkOilCostPerLiterLkr,
    existingBottles: product.stockBottles,
    existingUnitCostLkr: product.costPerBottleLkr,
  });

  if (
    !calc.ok ||
    calc.litersTransferred === undefined ||
    calc.remainingBulkOilL === undefined ||
    calc.blendedUnitCostLkr === undefined
  ) {
    return { ok: false, error: calc.error ?? "Bottling transfer failed." };
  }

  const botId = ctx.uid("bot");
  const nextBottles = product.stockBottles + countCheck.value!;

  const nextState: MillState = {
    ...prev,
    bulkOilL: calc.remainingBulkOilL,
    products: prev.products.map((p) =>
      p.id === input.productId
        ? {
            ...p,
            stockBottles: nextBottles,
            costPerBottleLkr: calc.blendedUnitCostLkr!,
          }
        : p
    ),
    bottlingRecords: [
      {
        id: botId,
        productId: input.productId,
        sizeLabel: product.sizeLabel,
        bottlesCount: countCheck.value!,
        litersTransferred: calc.litersTransferred,
        createdBy: ctx.user,
        createdAt: ctx.timestamp,
      },
      ...prev.bottlingRecords,
    ],
    stockLedger: [
      {
        id: ctx.uid("sl"),
        type: "bottling_transfer",
        description: `Bottled ${countCheck.value} × ${product.sizeLabel} (${calc.litersTransferred.toFixed(2)} L transfer)`,
        bulkDeltaL: -calc.litersTransferred,
        packedDeltaL: calc.litersTransferred,
        bottlesDelta: countCheck.value!,
        reason: "Bulk to bottled transfer",
        user: ctx.user,
        timestamp: ctx.timestamp,
      },
      ...prev.stockLedger,
    ],
    syncOutbox: [
      {
        id: ctx.uid("sync"),
        clientTxnId: input.clientTxnId ?? botId,
        entityType: "bottling",
        summary: `Bottled ${countCheck.value} × ${product.sizeLabel}`,
        status: ctx.isOffline ? "pending" : "synced",
        createdAt: ctx.timestamp,
        syncedAt: ctx.isOffline ? undefined : ctx.timestamp,
      },
      ...(prev.syncOutbox ?? []),
    ],
    auditLogs: [
      {
        id: ctx.uid("aud"),
        action: "BOTTLING_TRANSFER",
        txnId: botId,
        txnType: "BOTTLING",
        detail: `Transferred ${calc.litersTransferred.toFixed(2)} L bulk oil into ${countCheck.value} × ${product.sizeLabel}.`,
        previousValues: { bulkOilL: prev.bulkOilL, stockBottles: product.stockBottles },
        updatedValues: {
          bulkOilL: calc.remainingBulkOilL,
          stockBottles: nextBottles,
        },
        user: ctx.user,
        role: ctx.role,
        timestamp: ctx.timestamp,
      },
      ...prev.auditLogs,
    ],
  };

  return { ok: true, nextState };
}

export function applyOilStockAdjustment(
  prev: MillState,
  input: {
    clientTxnId?: string;
    target: "bulk" | string;
    deltaAmount: number;
    reason: string;
  },
  ctx: TransitionContext
): TransitionResult {
  if (!Number.isFinite(input.deltaAmount) || input.deltaAmount === 0) {
    return { ok: false, error: "Adjustment quantity must be a non-zero number." };
  }
  if (Math.abs(input.deltaAmount) > 50_000) {
    return { ok: false, error: "Single stock adjustment cannot exceed 50,000 units." };
  }

  const reasonCheck = validateRequiredText("Adjustment reason", input.reason, 3, 140);
  if (!reasonCheck.ok) return { ok: false, error: reasonCheck.error! };
  const cleanReason = reasonCheck.value!;
  const adjId = ctx.uid("sl");

  if (input.target === "bulk") {
    const bulkMl = litersToMl(prev.bulkOilL);
    const deltaMl = litersToMl(input.deltaAmount);
    if (bulkMl + deltaMl < 0) {
      return { ok: false, error: "Bulk oil stock cannot become negative." };
    }
    const nextBulkL = Number(((bulkMl + deltaMl) / 1000).toFixed(2));
    const cleanDeltaL = Number((deltaMl / 1000).toFixed(2));

    const nextState: MillState = {
      ...prev,
      bulkOilL: nextBulkL,
      stockLedger: [
        {
          id: adjId,
          type: "stock_adjustment",
          description: `Bulk oil adjustment (${cleanDeltaL > 0 ? "+" : ""}${cleanDeltaL.toFixed(2)} L)`,
          bulkDeltaL: cleanDeltaL,
          packedDeltaL: 0,
          bottlesDelta: 0,
          reason: cleanReason,
          user: ctx.user,
          timestamp: ctx.timestamp,
        },
        ...prev.stockLedger,
      ],
      syncOutbox: [
        {
          id: ctx.uid("sync"),
          clientTxnId: input.clientTxnId ?? adjId,
          entityType: "stock_adjustment",
          summary: `Bulk adjustment ${cleanDeltaL > 0 ? "+" : ""}${cleanDeltaL.toFixed(2)} L`,
          status: ctx.isOffline ? "pending" : "synced",
          createdAt: ctx.timestamp,
          syncedAt: ctx.isOffline ? undefined : ctx.timestamp,
        },
        ...(prev.syncOutbox ?? []),
      ],
      auditLogs: [
        {
          id: ctx.uid("aud"),
          action: "STOCK_ADJUSTMENT",
          txnId: adjId,
          txnType: "STOCK_ADJUSTMENT",
          detail: `Bulk oil adjusted by ${cleanDeltaL} L (${cleanReason}).`,
          reason: cleanReason,
          previousValues: { bulkOilL: prev.bulkOilL },
          updatedValues: { bulkOilL: nextBulkL },
          user: ctx.user,
          role: ctx.role,
          timestamp: ctx.timestamp,
        },
        ...prev.auditLogs,
      ],
    };
    return { ok: true, nextState };
  }

  const product = prev.products.find((p) => p.id === input.target);
  if (!product) return { ok: false, error: "Bottle SKU not found." };
  if (!Number.isInteger(input.deltaAmount)) {
    return { ok: false, error: "Bottle stock adjustments must be whole bottle counts." };
  }
  const bottlesDelta = input.deltaAmount;
  if (product.stockBottles + bottlesDelta < 0) {
    return { ok: false, error: `${product.sizeLabel} stock cannot become negative.` };
  }

  const nextBottles = product.stockBottles + bottlesDelta;
  const litersDelta = Number(
    ((bottlesDelta * litersToMl(product.litersPerBottle)) / 1000).toFixed(2)
  );

  const nextState: MillState = {
    ...prev,
    products: prev.products.map((p) =>
      p.id === input.target ? { ...p, stockBottles: nextBottles } : p
    ),
    stockLedger: [
      {
        id: adjId,
        type: "stock_adjustment",
        description: `${product.sizeLabel} bottle adjustment (${bottlesDelta > 0 ? "+" : ""}${bottlesDelta} bottles)`,
        bulkDeltaL: 0,
        packedDeltaL: litersDelta,
        bottlesDelta,
        reason: cleanReason,
        user: ctx.user,
        timestamp: ctx.timestamp,
      },
      ...prev.stockLedger,
    ],
    syncOutbox: [
      {
        id: ctx.uid("sync"),
        clientTxnId: input.clientTxnId ?? adjId,
        entityType: "stock_adjustment",
        summary: `${product.sizeLabel} ${bottlesDelta > 0 ? "+" : ""}${bottlesDelta} bottles`,
        status: ctx.isOffline ? "pending" : "synced",
        createdAt: ctx.timestamp,
        syncedAt: ctx.isOffline ? undefined : ctx.timestamp,
      },
      ...(prev.syncOutbox ?? []),
    ],
    auditLogs: [
      {
        id: ctx.uid("aud"),
        action: "STOCK_ADJUSTMENT",
        txnId: adjId,
        txnType: "STOCK_ADJUSTMENT",
        detail: `${product.sizeLabel} adjusted by ${bottlesDelta} bottles (${cleanReason}).`,
        reason: cleanReason,
        previousValues: { stockBottles: product.stockBottles },
        updatedValues: { stockBottles: nextBottles },
        user: ctx.user,
        role: ctx.role,
        timestamp: ctx.timestamp,
      },
      ...prev.auditLogs,
    ],
  };

  return { ok: true, nextState };
}

export function applyCreateBottleProduct(
  prev: MillState,
  input: {
    sizeLabel: string;
    litersPerBottle: number;
    priceLkr: number;
    barcode?: string;
    lowStockThreshold?: number;
  },
  ctx: TransitionContext
): TransitionResult<BottleProduct> {
  const sizeCheck = validateRequiredText("Bottle size label", input.sizeLabel, 2, 40);
  if (!sizeCheck.ok) return { ok: false, error: sizeCheck.error! };

  const litersCheck = validatePositiveNumber("Liters per bottle", input.litersPerBottle, 100);
  if (!litersCheck.ok) return { ok: false, error: litersCheck.error! };

  const priceCheck = validatePositiveNumber("Selling price", input.priceLkr, 500_000);
  if (!priceCheck.ok) return { ok: false, error: priceCheck.error! };

  const threshCheck = validatePositiveInt(
    "Low stock threshold",
    input.lowStockThreshold ?? 5,
    10_000
  );
  if (!threshCheck.ok) return { ok: false, error: threshCheck.error! };

  const cleanSize = sizeCheck.value!;
  const mlCode = String(Math.round(litersCheck.value! * 100)).padStart(4, "0");
  const rawBarcode = input.barcode?.trim()
    ? sanitizeText(input.barcode, 32)
    : `20000000${mlCode}`;

  const barcodeCheck = validateBarcode(rawBarcode);
  if (!barcodeCheck.ok) return { ok: false, error: barcodeCheck.error! };

  if (prev.products.some((p) => p.barcode === barcodeCheck.value)) {
    return { ok: false, error: `Barcode ${barcodeCheck.value} is already in use.` };
  }

  const newProduct: BottleProduct = {
    id: ctx.uid("sku"),
    sizeLabel: cleanSize,
    litersPerBottle: Number(litersCheck.value!.toFixed(3)),
    barcode: barcodeCheck.value!,
    priceLkr: roundCurrencyLkr(priceCheck.value!),
    costPerBottleLkr: Math.round(
      litersCheck.value! * prev.bulkOilCostPerLiterLkr + 15
    ),
    stockBottles: 0,
    lowStockThreshold: threshCheck.value!,
  };

  const nextState: MillState = {
    ...prev,
    products: [...prev.products, newProduct],
    auditLogs: [
      {
        id: ctx.uid("aud"),
        action: "PRODUCT_CREATED",
        txnId: newProduct.id,
        txnType: "PRODUCT_CREATE",
        detail: `Added ${cleanSize} (${newProduct.litersPerBottle} L) · Barcode ${newProduct.barcode} · Rs. ${newProduct.priceLkr}.`,
        updatedValues: {
          sizeLabel: cleanSize,
          litersPerBottle: newProduct.litersPerBottle,
          priceLkr: newProduct.priceLkr,
          barcode: newProduct.barcode,
        },
        user: ctx.user,
        role: ctx.role,
        timestamp: ctx.timestamp,
      },
      ...prev.auditLogs,
    ],
  };

  return { ok: true, nextState, data: newProduct };
}

export function applyUpdateProductPrice(
  prev: MillState,
  productId: string,
  newPriceLkr: number,
  ctx: TransitionContext
): TransitionResult {
  const priceCheck = validatePositiveNumber("Selling price", newPriceLkr, 500_000);
  if (!priceCheck.ok) return { ok: false, error: priceCheck.error! };

  const product = prev.products.find((p) => p.id === productId);
  if (!product) return { ok: false, error: "Product not found." };

  const cleanPrice = roundCurrencyLkr(priceCheck.value!);
  if (cleanPrice === product.priceLkr) {
    return { ok: false, error: "New price matches current selling price." };
  }

  const phId = ctx.uid("ph");
  const nextState: MillState = {
    ...prev,
    products: prev.products.map((p) =>
      p.id === productId ? { ...p, priceLkr: cleanPrice } : p
    ),
    priceHistory: [
      {
        id: phId,
        productId,
        sizeLabel: product.sizeLabel,
        oldPrice: product.priceLkr,
        newPrice: cleanPrice,
        changedBy: ctx.user,
        changedAt: ctx.timestamp,
      },
      ...prev.priceHistory,
    ],
    auditLogs: [
      {
        id: ctx.uid("aud"),
        action: "PRODUCT_PRICE_UPDATED",
        txnId: phId,
        txnType: "PRICE_UPDATE",
        detail: `${product.sizeLabel} selling price updated Rs. ${product.priceLkr} → Rs. ${cleanPrice}.`,
        previousValues: { priceLkr: product.priceLkr },
        updatedValues: { priceLkr: cleanPrice },
        user: ctx.user,
        role: ctx.role,
        timestamp: ctx.timestamp,
      },
      ...prev.auditLogs,
    ],
  };

  return { ok: true, nextState };
}

export function applyUpdatePurchaseRate(
  prev: MillState,
  materialId: MaterialId,
  newRatePerKg: number,
  ctx: TransitionContext
): TransitionResult {
  const rateCheck = validatePositiveNumber("Purchase rate per KG", newRatePerKg, 50_000);
  if (!rateCheck.ok) return { ok: false, error: rateCheck.error! };

  const material = prev.rawMaterials.find((m) => m.id === materialId);
  if (!material) return { ok: false, error: "Material not found." };

  const cleanRate = Number(rateCheck.value!.toFixed(2));
  const prhId = ctx.uid("prh");

  const nextState: MillState = {
    ...prev,
    rawMaterials: prev.rawMaterials.map((m) =>
      m.id === materialId ? { ...m, currentRatePerKg: cleanRate } : m
    ),
    purchaseRateHistory: [
      {
        id: prhId,
        materialId,
        materialName: material.name,
        oldRate: material.currentRatePerKg,
        newRate: cleanRate,
        changedBy: ctx.user,
        changedAt: ctx.timestamp,
      },
      ...prev.purchaseRateHistory,
    ],
    auditLogs: [
      {
        id: ctx.uid("aud"),
        action: "PURCHASE_RATE_UPDATED",
        txnId: prhId,
        txnType: "PURCHASE_RATE_UPDATE",
        detail: `${material.name} rate updated from Rs. ${material.currentRatePerKg} to Rs. ${cleanRate}/KG (historical bills unchanged).`,
        previousValues: { currentRatePerKg: material.currentRatePerKg },
        updatedValues: { currentRatePerKg: cleanRate },
        user: ctx.user,
        role: ctx.role,
        timestamp: ctx.timestamp,
      },
      ...prev.auditLogs,
    ],
  };

  return { ok: true, nextState };
}

export function applyAddSupplier(
  prev: MillState,
  input: { name: string; phone: string; village: string },
  ctx: TransitionContext
): TransitionResult {
  const nameCheck = validateRequiredText("Supplier name", input.name, 2, 60);
  if (!nameCheck.ok) return { ok: false, error: nameCheck.error! };
  const phoneCheck = validatePhone(input.phone);
  if (!phoneCheck.ok) return { ok: false, error: phoneCheck.error! };

  const cleanVillage = sanitizeText(input.village, 60) || "—";
  const supId = ctx.uid("sup");
  const code = `SUP-${String(prev.suppliers.length + 1).padStart(3, "0")}`;

  const nextState: MillState = {
    ...prev,
    suppliers: [
      ...prev.suppliers,
      {
        id: supId,
        code,
        name: nameCheck.value!,
        phone: phoneCheck.value!,
        village: cleanVillage,
        payableBalanceLkr: 0,
      },
    ],
    auditLogs: [
      {
        id: ctx.uid("aud"),
        action: "SUPPLIER_ADDED",
        txnId: supId,
        txnType: "SUPPLIER_CREATE",
        detail: `Added supplier ${nameCheck.value!} (${code}).`,
        updatedValues: { code, name: nameCheck.value! },
        user: ctx.user,
        role: ctx.role,
        timestamp: ctx.timestamp,
      },
      ...prev.auditLogs,
    ],
  };

  return { ok: true, nextState };
}

export function applySettleSupplierPayable(
  prev: MillState,
  input: { supplierId: string; amountLkr: number },
  ctx: TransitionContext
): TransitionResult {
  const sup = prev.suppliers.find((s) => s.id === input.supplierId);
  if (!sup) return { ok: false, error: "Supplier not found." };

  const amtCheck = validatePositiveNumber(
    "Payment amount",
    input.amountLkr,
    Math.max(1, sup.payableBalanceLkr)
  );
  if (!amtCheck.ok || roundCurrencyLkr(amtCheck.value!) > sup.payableBalanceLkr) {
    return {
      ok: false,
      error: `Amount must be between Rs. 1 and Rs. ${sup.payableBalanceLkr.toLocaleString()}.`,
    };
  }

  const cleanAmount = roundCurrencyLkr(amtCheck.value!);
  const nextPayable = sup.payableBalanceLkr - cleanAmount;
  const cashId = ctx.uid("cash");

  const nextState: MillState = {
    ...prev,
    suppliers: prev.suppliers.map((s) =>
      s.id === input.supplierId ? { ...s, payableBalanceLkr: nextPayable } : s
    ),
    cashEntries: [
      {
        id: cashId,
        type: "outflow",
        source: "Supplier Payment",
        description: `Payable settlement · ${sup.name} (${sup.code})`,
        amountLkr: cleanAmount,
        user: ctx.user,
        timestamp: ctx.timestamp,
      },
      ...prev.cashEntries,
    ],
    auditLogs: [
      {
        id: ctx.uid("aud"),
        action: "SUPPLIER_PAYMENT",
        txnId: cashId,
        txnType: "SUPPLIER_PAYMENT",
        detail: `Paid Rs. ${cleanAmount.toLocaleString()} to ${sup.name} (${sup.code}).`,
        previousValues: { payableBalanceLkr: sup.payableBalanceLkr },
        updatedValues: { payableBalanceLkr: nextPayable, paidLkr: cleanAmount },
        user: ctx.user,
        role: ctx.role,
        timestamp: ctx.timestamp,
      },
      ...prev.auditLogs,
    ],
  };

  return { ok: true, nextState };
}

export function applyAddExpense(
  prev: MillState,
  input: {
    clientTxnId?: string;
    categoryId: string;
    description: string;
    amountLkr: number;
    paymentMethod: "Cash" | "Bank Transfer";
    includeInPnl?: boolean;
  },
  ctx: TransitionContext
): TransitionResult {
  const cat = prev.expenseCategories.find((c) => c.id === input.categoryId);
  if (!cat) return { ok: false, error: "Select an expense category." };

  const amtCheck = validatePositiveNumber("Expense amount", input.amountLkr, 50_000_000);
  if (!amtCheck.ok) return { ok: false, error: amtCheck.error! };

  const cleanDesc = sanitizeText(input.description, 100) || cat.name;
  const cleanAmount = roundCurrencyLkr(amtCheck.value!);
  if (cleanAmount <= 0) return { ok: false, error: "Amount must be >= Rs. 1." };

  const effectiveIncludeInPnl =
    input.includeInPnl !== undefined ? input.includeInPnl : cat.includeInPnl;
  const expId = ctx.uid("exp");

  const nextState: MillState = {
    ...prev,
    expenses: [
      {
        id: expId,
        categoryId: cat.id,
        categoryName: cat.name,
        description: cleanDesc,
        amountLkr: cleanAmount,
        paymentMethod: input.paymentMethod,
        includeInPnl: effectiveIncludeInPnl,
        recordedBy: ctx.user,
        date: ctx.todayDate,
      },
      ...prev.expenses,
    ],
    cashEntries:
      input.paymentMethod === "Cash"
        ? [
            {
              id: ctx.uid("cash"),
              type: "outflow",
              source: "Expense",
              description: `${cat.name} · ${cleanDesc}`,
              amountLkr: cleanAmount,
              user: ctx.user,
              timestamp: ctx.timestamp,
            },
            ...prev.cashEntries,
          ]
        : prev.cashEntries,
    syncOutbox: [
      {
        id: ctx.uid("sync"),
        clientTxnId: input.clientTxnId ?? expId,
        entityType: "expense",
        summary: `${cat.name} · ${formatCurrencyText(cleanAmount)}`,
        status: ctx.isOffline ? "pending" : "synced",
        createdAt: ctx.timestamp,
        syncedAt: ctx.isOffline ? undefined : ctx.timestamp,
      },
      ...(prev.syncOutbox ?? []),
    ],
    auditLogs: [
      {
        id: ctx.uid("aud"),
        action: "EXPENSE_RECORDED",
        txnId: expId,
        txnType: "EXPENSE",
        detail: `${cat.name}: Rs. ${cleanAmount.toLocaleString()} (${input.paymentMethod}).`,
        updatedValues: {
          category: cat.name,
          amountLkr: cleanAmount,
          includeInPnl: effectiveIncludeInPnl,
        },
        user: ctx.user,
        role: ctx.role,
        timestamp: ctx.timestamp,
      },
      ...prev.auditLogs,
    ],
  };

  return { ok: true, nextState };
}

export function applyRecordPayroll(
  prev: MillState,
  input: {
    clientTxnId?: string;
    staffId: string;
    kind: PayrollRecord["kind"];
    grossAmountLkr: number;
    settleAdvance: boolean;
    advanceSettleAmountLkr?: number;
    note: string;
  },
  ctx: TransitionContext
): TransitionResult {
  const member = prev.staff.find((s) => s.id === input.staffId);
  if (!member) return { ok: false, error: "Select a staff member." };

  const amtCheck = validatePositiveNumber("Payroll amount", input.grossAmountLkr, 5_000_000);
  if (!amtCheck.ok) return { ok: false, error: amtCheck.error! };

  const cleanGross = roundCurrencyLkr(amtCheck.value!);
  if (cleanGross <= 0) return { ok: false, error: "Payroll amount must be >= Rs. 1." };

  const maxSettle = Math.min(member.advanceBalanceLkr, cleanGross);
  if (
    input.settleAdvance &&
    input.kind !== "Advance" &&
    input.advanceSettleAmountLkr !== undefined
  ) {
    if (
      !Number.isFinite(input.advanceSettleAmountLkr) ||
      input.advanceSettleAmountLkr < 0
    ) {
      return { ok: false, error: "Advance settlement amount cannot be negative." };
    }
  }

  const requestedSettle =
    input.advanceSettleAmountLkr !== undefined &&
    Number.isFinite(input.advanceSettleAmountLkr)
      ? Math.max(0, Math.min(maxSettle, roundCurrencyLkr(input.advanceSettleAmountLkr)))
      : maxSettle;

  const advanceDeducted =
    input.kind !== "Advance" && input.settleAdvance ? requestedSettle : 0;
  const netPaidLkr = cleanGross - advanceDeducted;
  const cleanNote = sanitizeText(input.note, 100) || input.kind;
  const payId = ctx.uid("pay");

  const nextAdvance =
    input.kind === "Advance"
      ? member.advanceBalanceLkr + cleanGross
      : member.advanceBalanceLkr - advanceDeducted;

  const nextState: MillState = {
    ...prev,
    staff: prev.staff.map((s) =>
      s.id === input.staffId ? { ...s, advanceBalanceLkr: nextAdvance } : s
    ),
    payrollRecords: [
      {
        id: payId,
        staffId: input.staffId,
        staffName: member.name,
        kind: input.kind,
        grossAmountLkr: cleanGross,
        advanceDeductedLkr: advanceDeducted,
        netPaidLkr,
        note: cleanNote,
        recordedBy: ctx.user,
        date: ctx.todayDate,
      },
      ...prev.payrollRecords,
    ],
    cashEntries:
      netPaidLkr > 0
        ? [
            {
              id: ctx.uid("cash"),
              type: "outflow",
              source: "Payroll",
              description: `${cleanNote} · ${member.name}`,
              amountLkr: netPaidLkr,
              user: ctx.user,
              timestamp: ctx.timestamp,
            },
            ...prev.cashEntries,
          ]
        : prev.cashEntries,
    syncOutbox: [
      {
        id: ctx.uid("sync"),
        clientTxnId: input.clientTxnId ?? payId,
        entityType: "payroll",
        summary: `${member.name} · ${input.kind} ${formatCurrencyText(cleanGross)}`,
        status: ctx.isOffline ? "pending" : "synced",
        createdAt: ctx.timestamp,
        syncedAt: ctx.isOffline ? undefined : ctx.timestamp,
      },
      ...(prev.syncOutbox ?? []),
    ],
    auditLogs: [
      {
        id: ctx.uid("aud"),
        action: "PAYROLL_RECORDED",
        txnId: payId,
        txnType: "PAYROLL",
        detail: `${cleanNote} (${input.kind}) for ${member.name}: Gross Rs. ${cleanGross.toLocaleString()}, Net cash Rs. ${netPaidLkr.toLocaleString()}.`,
        previousValues: { advanceBalanceLkr: member.advanceBalanceLkr },
        updatedValues: {
          grossAmountLkr: cleanGross,
          advanceDeductedLkr: advanceDeducted,
          netPaidLkr,
          advanceBalanceLkr: nextAdvance,
        },
        user: ctx.user,
        role: ctx.role,
        timestamp: ctx.timestamp,
      },
      ...prev.auditLogs,
    ],
  };

  return { ok: true, nextState };
}

export function applyAddCashAdjustment(
  prev: MillState,
  input: { type: "inflow" | "outflow"; amountLkr: number; description: string },
  ctx: TransitionContext
): TransitionResult {
  const amtCheck = validatePositiveNumber(
    "Adjustment amount",
    input.amountLkr,
    50_000_000
  );
  if (!amtCheck.ok) return { ok: false, error: amtCheck.error! };

  const descCheck = validateRequiredText("Description", input.description, 3, 120);
  if (!descCheck.ok) return { ok: false, error: descCheck.error! };

  const cleanAmount = roundCurrencyLkr(amtCheck.value!);
  const cashId = ctx.uid("cash");

  const nextState: MillState = {
    ...prev,
    cashEntries: [
      {
        id: cashId,
        type: input.type,
        source: "Manual Adjustment",
        description: descCheck.value!,
        amountLkr: cleanAmount,
        user: ctx.user,
        timestamp: ctx.timestamp,
      },
      ...prev.cashEntries,
    ],
    auditLogs: [
      {
        id: ctx.uid("aud"),
        action: "CASH_ADJUSTMENT",
        txnId: cashId,
        txnType: "CASH_ADJUSTMENT",
        detail: `Manual cash ${input.type} of Rs. ${cleanAmount.toLocaleString()}: ${descCheck.value!}`,
        reason: descCheck.value!,
        updatedValues: { type: input.type, amountLkr: cleanAmount },
        user: ctx.user,
        role: ctx.role,
        timestamp: ctx.timestamp,
      },
      ...prev.auditLogs,
    ],
  };

  return { ok: true, nextState };
}

export function applyRecordRawMaterialSale(
  prev: MillState,
  input: {
    clientTxnId?: string;
    materialId: MaterialId;
    qtyKg: number;
    ratePerKg: number;
    buyerLabel: string;
    paymentMethod: "Cash" | "Card" | "Bank Transfer";
    note?: string;
  },
  ctx: TransitionContext
): TransitionResult<RawMaterialSale> {
  if (
    input.clientTxnId &&
    (prev.rawMaterialSales ?? []).some((s) => s.clientTxnId === input.clientTxnId)
  ) {
    return {
      ok: false,
      error: "Raw material sale already recorded (duplicate prevented).",
    };
  }

  const material = prev.rawMaterials.find((m) => m.id === input.materialId);
  if (!material) return { ok: false, error: "Select a valid raw material." };

  const qtyCheck = validatePositiveNumber("Quantity sold (KG)", input.qtyKg, 100_000);
  if (!qtyCheck.ok) return { ok: false, error: qtyCheck.error! };

  if (kgToGrams(qtyCheck.value!) > kgToGrams(material.stockKg)) {
    return {
      ok: false,
      error: `Insufficient ${material.name} stock: only ${material.stockKg} kg available.`,
    };
  }

  const rateCheck = validatePositiveNumber("Selling price / KG", input.ratePerKg, 50_000);
  if (!rateCheck.ok) return { ok: false, error: rateCheck.error! };

  const calc = calculateRawSaleTotals(
    qtyCheck.value!,
    rateCheck.value!,
    material.avgCostPerKg ?? material.currentRatePerKg
  );
  if (!calc.ok || calc.qtyKg === undefined || calc.totalAmountLkr === undefined) {
    return { ok: false, error: calc.error ?? "Invalid raw material sale calculation." };
  }

  const cleanBuyer = sanitizeText(input.buyerLabel, 60) || "Walk-in Buyer";
  const cleanNote = sanitizeText(input.note ?? "", 100) || "Raw material sale";
  const nextSeq = prev.nextRawSaleSeq ?? 1;
  const billNumber = `RAW-${String(nextSeq).padStart(4, "0")}`;
  const rawSaleId = ctx.uid("rsale");
  const nextStockKg = roundWeightKg(material.stockKg - calc.qtyKg);

  const newSale: RawMaterialSale = {
    id: rawSaleId,
    clientTxnId: input.clientTxnId,
    billNumber,
    materialId: material.id,
    materialName: material.name,
    qtyKg: calc.qtyKg,
    ratePerKg: rateCheck.value!,
    totalAmountLkr: calc.totalAmountLkr,
    cogsLkr: calc.cogsLkr ?? 0,
    buyerLabel: cleanBuyer,
    paymentMethod: input.paymentMethod,
    note: cleanNote,
    status: "Completed",
    recordedBy: ctx.user,
    createdAt: ctx.timestamp,
  };

  const nextState: MillState = {
    ...prev,
    rawMaterials: prev.rawMaterials.map((m) =>
      m.id === material.id ? { ...m, stockKg: nextStockKg } : m
    ),
    rawMaterialSales: [newSale, ...(prev.rawMaterialSales ?? [])],
    cashEntries:
      input.paymentMethod === "Cash"
        ? [
            {
              id: ctx.uid("cash"),
              type: "inflow",
              source: "Raw Material Sale",
              description: `${billNumber} · ${cleanBuyer} (${calc.qtyKg} kg ${material.name})`,
              amountLkr: calc.totalAmountLkr,
              user: ctx.user,
              timestamp: ctx.timestamp,
            },
            ...prev.cashEntries,
          ]
        : prev.cashEntries,
    syncOutbox: [
      {
        id: ctx.uid("sync"),
        clientTxnId: input.clientTxnId ?? rawSaleId,
        entityType: "raw_sale",
        summary: `${billNumber} · ${calc.qtyKg} kg ${material.name} (${formatCurrencyText(calc.totalAmountLkr)})`,
        status: ctx.isOffline ? "pending" : "synced",
        createdAt: ctx.timestamp,
        syncedAt: ctx.isOffline ? undefined : ctx.timestamp,
      },
      ...(prev.syncOutbox ?? []),
    ],
    auditLogs: [
      {
        id: ctx.uid("aud"),
        action: "RAW_MATERIAL_SALE",
        txnId: rawSaleId,
        txnType: "RAW_MATERIAL_SALE",
        detail: `${billNumber}: sold ${calc.qtyKg} kg ${material.name} to ${cleanBuyer} for ${formatCurrencyText(calc.totalAmountLkr)} (${input.paymentMethod}).`,
        previousValues: { rawStockKg: material.stockKg },
        updatedValues: {
          rawStockKg: nextStockKg,
          totalAmountLkr: calc.totalAmountLkr,
        },
        user: ctx.user,
        role: ctx.role,
        timestamp: ctx.timestamp,
      },
      ...prev.auditLogs,
    ],
    nextRawSaleSeq: nextSeq + 1,
  };

  return { ok: true, nextState, data: newSale };
}

export function applyCancelRawMaterialSale(
  prev: MillState,
  input: {
    clientTxnId?: string;
    rawSaleId: string;
    reason: string;
  },
  ctx: TransitionContext
): TransitionResult {
  const sale = (prev.rawMaterialSales ?? []).find((s) => s.id === input.rawSaleId);
  if (!sale) return { ok: false, error: "Raw material sale record not found." };
  if (sale.status === "Cancelled") {
    return { ok: false, error: `${sale.billNumber} is already cancelled.` };
  }

  const reasonCheck = validateRequiredText("Cancellation reason", input.reason, 3, 140);
  if (!reasonCheck.ok) return { ok: false, error: reasonCheck.error! };
  const cleanReason = reasonCheck.value!;

  const material = prev.rawMaterials.find((m) => m.id === sale.materialId);
  const restoredKg = material
    ? roundWeightKg(material.stockKg + sale.qtyKg)
    : sale.qtyKg;

  const nextState: MillState = {
    ...prev,
    rawMaterials: prev.rawMaterials.map((m) =>
      m.id === sale.materialId ? { ...m, stockKg: restoredKg } : m
    ),
    rawMaterialSales: (prev.rawMaterialSales ?? []).map((s) =>
      s.id === sale.id
        ? {
            ...s,
            status: "Cancelled" as const,
            cancelledAt: ctx.timestamp,
            cancelledBy: ctx.user,
            cancellationReason: cleanReason,
          }
        : s
    ),
    cashEntries:
      sale.paymentMethod === "Cash"
        ? [
            {
              id: ctx.uid("cash"),
              type: "outflow",
              source: "Raw Sale Void",
              description: `Voided ${sale.billNumber} · ${sale.buyerLabel} (${cleanReason})`,
              amountLkr: sale.totalAmountLkr,
              user: ctx.user,
              timestamp: ctx.timestamp,
            },
            ...prev.cashEntries,
          ]
        : prev.cashEntries,
    auditLogs: [
      {
        id: ctx.uid("aud"),
        action: "RAW_MATERIAL_SALE_CANCELLED",
        txnId: sale.id,
        txnType: "RAW_MATERIAL_SALE_CANCELLATION",
        detail: `Cancelled ${sale.billNumber}: restored ${sale.qtyKg} kg ${sale.materialName}, reversed ${sale.paymentMethod} ${formatCurrencyText(sale.totalAmountLkr)}.`,
        reason: cleanReason,
        previousValues: { status: sale.status, totalAmountLkr: sale.totalAmountLkr },
        updatedValues: { status: "Cancelled", rawStockKg: restoredKg },
        user: ctx.user,
        role: ctx.role,
        timestamp: ctx.timestamp,
      },
      ...prev.auditLogs,
    ],
  };

  return { ok: true, nextState };
}
