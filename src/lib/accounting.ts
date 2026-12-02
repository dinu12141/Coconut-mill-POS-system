import type {
  CashRegisterEntry,
  MillState,
  SaleBill,
  SaleLineItem,
} from "@/types/system";

/**
 * Fixed-point scale factors to avoid JavaScript IEEE-754 floating-point drift:
 * - Weights in integer grams (1 KG = 1,000 g)
 * - Volumes in integer milliliters (1 L = 1,000 ml)
 * - Monetary intermediates in integer cents (1 LKR = 100 cents), rounded to nearest LKR rupee
 */
const WEIGHT_SCALE = 1000;
const VOLUME_SCALE = 1000;
const CURRENCY_SCALE = 100;

export function roundWeightKg(kg: number): number {
  return Math.round((kg + Number.EPSILON) * WEIGHT_SCALE) / WEIGHT_SCALE;
}

export function kgToGrams(kg: number): number {
  return Math.round((kg + Number.EPSILON) * WEIGHT_SCALE);
}

export function gramsToKg(grams: number): number {
  return grams / WEIGHT_SCALE;
}

export function litersToMl(liters: number): number {
  return Math.round((liters + Number.EPSILON) * VOLUME_SCALE);
}

export function mlToLiters(ml: number): number {
  return Number((ml / VOLUME_SCALE).toFixed(3));
}

export function lkrToCents(lkr: number): number {
  return Math.round((lkr + Number.EPSILON) * CURRENCY_SCALE);
}

export function centsToLkrRound(cents: number): number {
  return Math.round(cents / CURRENCY_SCALE);
}

export function roundCurrencyLkr(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return centsToLkrRound(lkrToCents(amount));
}

/**
 * Exact weighted average cost per unit using integer scaled quantities.
 */
export function calcWeightedAvgCost(
  existingQty: number,
  existingUnitCost: number,
  addedQty: number,
  addedUnitCost: number,
  scale = WEIGHT_SCALE,
  precisionDecimals = 2
): number {
  const existingScaled = Math.round(existingQty * scale);
  const addedScaled = Math.round(addedQty * scale);
  const totalScaled = existingScaled + addedScaled;
  if (totalScaled <= 0) return Number(addedUnitCost.toFixed(precisionDecimals));

  const totalCostScaled =
    existingScaled * lkrToCents(existingUnitCost) +
    addedScaled * lkrToCents(addedUnitCost);
  const avgLkr = totalCostScaled / (totalScaled * CURRENCY_SCALE);
  return Number(avgLkr.toFixed(precisionDecimals));
}

export interface SaleCalcLineInput {
  productId: string;
  sizeLabel: string;
  barcode: string;
  litersPerBottle: number;
  qty: number;
  unitPriceLkr: number;
  unitCostLkr: number;
}

export interface SaleCalcResult {
  ok: boolean;
  error?: string;
  items?: SaleLineItem[];
  subtotalLkr?: number;
  discountLkr?: number;
  totalAmountLkr?: number;
  totalCogsLkr?: number;
  totalBottles?: number;
  totalLiters?: number;
}

export function calculateSaleTotals(
  lines: SaleCalcLineInput[],
  rawDiscountLkr = 0
): SaleCalcResult {
  if (lines.length === 0) {
    return { ok: false, error: "Bill is empty. Add at least one bottle." };
  }

  let subtotalCents = 0;
  let totalCogsCents = 0;
  let totalBottles = 0;
  let totalMl = 0;
  const saleItems: SaleLineItem[] = [];

  for (const line of lines) {
    if (!Number.isInteger(line.qty) || line.qty <= 0) {
      return { ok: false, error: `Invalid quantity for ${line.sizeLabel}.` };
    }
    if (!Number.isFinite(line.unitPriceLkr) || line.unitPriceLkr <= 0) {
      return { ok: false, error: `Invalid selling price for ${line.sizeLabel}.` };
    }

    const lineCents = line.qty * lkrToCents(line.unitPriceLkr);
    const lineCogsCents = line.qty * lkrToCents(line.unitCostLkr);
    const lineMl = line.qty * litersToMl(line.litersPerBottle);

    subtotalCents += lineCents;
    totalCogsCents += lineCogsCents;
    totalBottles += line.qty;
    totalMl += lineMl;

    saleItems.push({
      productId: line.productId,
      sizeLabel: line.sizeLabel,
      barcode: line.barcode,
      litersPerBottle: line.litersPerBottle,
      qty: line.qty,
      unitPriceLkr: centsToLkrRound(lkrToCents(line.unitPriceLkr)),
      unitCostLkr: centsToLkrRound(lkrToCents(line.unitCostLkr)),
      lineTotalLkr: centsToLkrRound(lineCents),
      returnedQty: 0,
    });
  }

  const subtotalLkr = centsToLkrRound(subtotalCents);
  if (!Number.isFinite(rawDiscountLkr) || rawDiscountLkr < 0) {
    return { ok: false, error: "Discount cannot be negative." };
  }
  const discountLkr = roundCurrencyLkr(rawDiscountLkr);
  if (discountLkr > subtotalLkr) {
    return {
      ok: false,
      error: `Discount (Rs. ${discountLkr.toLocaleString()}) cannot exceed subtotal (Rs. ${subtotalLkr.toLocaleString()}).`,
    };
  }

  const totalAmountLkr = subtotalLkr - discountLkr;
  const totalCogsLkr = centsToLkrRound(totalCogsCents);
  const totalLiters = Number((totalMl / VOLUME_SCALE).toFixed(2));

  return {
    ok: true,
    items: saleItems,
    subtotalLkr,
    discountLkr,
    totalAmountLkr,
    totalCogsLkr,
    totalBottles,
    totalLiters,
  };
}

/**
 * Calculates refund amount respecting any bill-level discount so cumulative refunds
 * never exceed the net amount originally paid by the customer.
 */
export function calculateProportionalRefundLkr(
  bill: SaleBill,
  line: SaleLineItem,
  qtyToReturn: number
): number {
  const grossUnitRefundCents = qtyToReturn * lkrToCents(line.unitPriceLkr);
  const subtotalLkr = bill.subtotalLkr ?? bill.totalAmountLkr + (bill.discountLkr ?? 0);
  if (subtotalLkr <= 0 || (bill.discountLkr ?? 0) <= 0) {
    return centsToLkrRound(grossUnitRefundCents);
  }
  const netRatio = bill.totalAmountLkr / subtotalLkr;
  const alreadyRefunded = bill.totalRefundedLkr ?? 0;
  const maxRemainingRefund = Math.max(0, bill.totalAmountLkr - alreadyRefunded);
  const proportional = Math.round((grossUnitRefundCents * netRatio) / CURRENCY_SCALE);
  return Math.min(maxRemainingRefund, proportional);
}

export function calculatePurchaseTotals(
  grossWeightKg: number,
  tareWeightKg: number,
  ratePerKg: number
): {
  ok: boolean;
  error?: string;
  grossWeightKg?: number;
  tareWeightKg?: number;
  netWeightKg?: number;
  totalAmountLkr?: number;
} {
  if (!Number.isFinite(grossWeightKg) || grossWeightKg <= 0) {
    return { ok: false, error: "Gross weight must be greater than 0 KG." };
  }
  if (!Number.isFinite(tareWeightKg) || tareWeightKg < 0) {
    return { ok: false, error: "Tare weight cannot be negative." };
  }
  const grossG = kgToGrams(grossWeightKg);
  const tareG = kgToGrams(tareWeightKg);
  if (tareG >= grossG) {
    return {
      ok: false,
      error: "Tare weight must be 0 or greater and less than Gross weight.",
    };
  }
  if (!Number.isFinite(ratePerKg) || ratePerKg <= 0) {
    return { ok: false, error: "Rate per KG must be greater than 0." };
  }

  const netG = grossG - tareG;
  const rateCents = lkrToCents(ratePerKg);
  // netG / 1000 * rateCents / 100
  const totalAmountLkr = Math.round((netG * rateCents) / (WEIGHT_SCALE * CURRENCY_SCALE));
  if (totalAmountLkr <= 0) {
    return { ok: false, error: "Total purchase payable must be at least Rs. 1." };
  }

  return {
    ok: true,
    grossWeightKg: gramsToKg(grossG),
    tareWeightKg: gramsToKg(tareG),
    netWeightKg: gramsToKg(netG),
    totalAmountLkr,
  };
}

export function calculateRawSaleTotals(
  qtyKg: number,
  ratePerKg: number,
  avgCostPerKg = 0
): {
  ok: boolean;
  error?: string;
  qtyKg?: number;
  totalAmountLkr?: number;
  cogsLkr?: number;
} {
  if (!Number.isFinite(qtyKg) || qtyKg <= 0) {
    return { ok: false, error: "Quantity sold must be greater than 0 KG." };
  }
  if (!Number.isFinite(ratePerKg) || ratePerKg <= 0) {
    return { ok: false, error: "Selling price per KG must be greater than 0." };
  }
  const qtyG = kgToGrams(qtyKg);
  const rateCents = lkrToCents(ratePerKg);
  const costCents = lkrToCents(Math.max(0, avgCostPerKg));
  const totalAmountLkr = Math.round((qtyG * rateCents) / (WEIGHT_SCALE * CURRENCY_SCALE));
  const cogsLkr = Math.round((qtyG * costCents) / (WEIGHT_SCALE * CURRENCY_SCALE));
  if (totalAmountLkr <= 0) {
    return { ok: false, error: "Total raw material sale must be at least Rs. 1." };
  }
  return {
    ok: true,
    qtyKg: gramsToKg(qtyG),
    totalAmountLkr,
    cogsLkr,
  };
}

export function calculateProductionMetrics(input: {
  consumedKg: number;
  actualOilOutputL: number;
  byProductKg: number;
  lossKg: number;
  materialAvgCostPerKg: number;
  processingCostLkr: number;
  existingBulkOilL: number;
  existingBulkCostPerLiterLkr: number;
}): {
  ok: boolean;
  error?: string;
  yieldPercent?: number;
  batchCostPerLiterLkr?: number;
  nextBulkOilL?: number;
  nextBulkCostPerLiterLkr?: number;
} {
  const {
    consumedKg,
    actualOilOutputL,
    byProductKg,
    lossKg,
    materialAvgCostPerKg,
    processingCostLkr,
    existingBulkOilL,
    existingBulkCostPerLiterLkr,
  } = input;

  const consumedG = kgToGrams(consumedKg);
  const byProdG = kgToGrams(byProductKg);
  const lossG = kgToGrams(lossKg);
  const outputMl = litersToMl(actualOilOutputL);

  if (consumedG <= 0 || outputMl <= 0) {
    return { ok: false, error: "Consumed KG and oil output (L) must be positive." };
  }
  if (byProdG < 0 || lossG < 0) {
    return { ok: false, error: "By-product and loss weights cannot be negative." };
  }
  // Conservation guard: by-product + process loss alone cannot exceed total raw input
  if (byProdG + lossG > consumedG) {
    return {
      ok: false,
      error: `By-product (${byProductKg} kg) + loss (${lossKg} kg) exceeds consumed input (${consumedKg} kg).`,
    };
  }

  const yieldPercent = Number(((outputMl / consumedG) * 100).toFixed(1));
  const rawMaterialCostCents = Math.round(
    (consumedG * lkrToCents(materialAvgCostPerKg)) / WEIGHT_SCALE
  );
  const processingCents = lkrToCents(Math.max(0, processingCostLkr));
  const batchTotalCents = rawMaterialCostCents + processingCents;
  const batchCostPerLiterLkr = Math.round(
    batchTotalCents / ((outputMl / VOLUME_SCALE) * CURRENCY_SCALE)
  );

  const existingMl = litersToMl(existingBulkOilL);
  const nextBulkMl = existingMl + outputMl;
  const nextBulkOilL = Number((nextBulkMl / VOLUME_SCALE).toFixed(2));

  const nextBulkCostPerLiterLkr = calcWeightedAvgCost(
    existingBulkOilL,
    existingBulkCostPerLiterLkr,
    actualOilOutputL,
    batchCostPerLiterLkr,
    VOLUME_SCALE,
    0
  );

  return {
    ok: true,
    yieldPercent,
    batchCostPerLiterLkr,
    nextBulkOilL,
    nextBulkCostPerLiterLkr,
  };
}

export function calculateBottlingMetrics(input: {
  bottlesCount: number;
  litersPerBottle: number;
  availableBulkOilL: number;
  bulkCostPerLiterLkr: number;
  existingBottles: number;
  existingUnitCostLkr: number;
  packagingFeePerBottleLkr?: number;
}): {
  ok: boolean;
  error?: string;
  litersTransferred?: number;
  remainingBulkOilL?: number;
  blendedUnitCostLkr?: number;
} {
  const {
    bottlesCount,
    litersPerBottle,
    availableBulkOilL,
    bulkCostPerLiterLkr,
    existingBottles,
    existingUnitCostLkr,
    packagingFeePerBottleLkr = 15,
  } = input;

  if (!Number.isInteger(bottlesCount) || bottlesCount <= 0) {
    return { ok: false, error: "Bottle count must be a positive whole number." };
  }
  const unitMl = litersToMl(litersPerBottle);
  if (unitMl <= 0) {
    return { ok: false, error: "Invalid bottle volume." };
  }

  const transferMl = bottlesCount * unitMl;
  const availableMl = litersToMl(availableBulkOilL);
  if (transferMl > availableMl) {
    return {
      ok: false,
      error: `Requires ${(transferMl / VOLUME_SCALE).toFixed(2)} L bulk oil, but only ${availableBulkOilL.toFixed(2)} L is available.`,
    };
  }

  const remainingMl = availableMl - transferMl;
  const newlyBottledUnitCost = Math.round(
    (lkrToCents(bulkCostPerLiterLkr) * unitMl) / (VOLUME_SCALE * CURRENCY_SCALE) +
      packagingFeePerBottleLkr
  );
  const blendedUnitCostLkr = calcWeightedAvgCost(
    existingBottles,
    existingUnitCostLkr,
    bottlesCount,
    newlyBottledUnitCost,
    1,
    0
  );

  return {
    ok: true,
    litersTransferred: Number((transferMl / VOLUME_SCALE).toFixed(2)),
    remainingBulkOilL: Number((remainingMl / VOLUME_SCALE).toFixed(2)),
    blendedUnitCostLkr,
  };
}

export function calculateCashBalance(entries: CashRegisterEntry[]): number {
  return entries.reduce(
    (sum, entry) =>
      entry.type === "inflow"
        ? sum + roundCurrencyLkr(entry.amountLkr)
        : sum - roundCurrencyLkr(entry.amountLkr),
    0
  );
}

export function calculateTodayMetrics(
  state: Pick<
    MillState,
    "salesBills" | "saleReturns" | "expenses" | "payrollRecords"
  > & { rawMaterialSales?: MillState["rawMaterialSales"] },
  todayPrefix: string
) {
  const activeBills = state.salesBills.filter((b) => b.status !== "Cancelled");
  const todayActiveBills = activeBills.filter((b) =>
    b.createdAt.startsWith(todayPrefix)
  );
  const scopeBills = todayActiveBills.length > 0 ? todayActiveBills : activeBills;

  let revenueLkr = 0;
  let cogsLkr = 0;
  let bottlesSold = 0;
  let totalMlSold = 0;

  for (const bill of scopeBills) {
    const refundedOnBill = bill.totalRefundedLkr ?? 0;
    revenueLkr += Math.max(0, bill.totalAmountLkr - refundedOnBill);
    for (const item of bill.items) {
      const netQty = Math.max(0, item.qty - item.returnedQty);
      bottlesSold += netQty;
      cogsLkr += netQty * item.unitCostLkr;
      totalMlSold += netQty * litersToMl(item.litersPerBottle);
    }
  }

  const activeRawSales = (state.rawMaterialSales ?? []).filter(
    (r) => r.status !== "Cancelled"
  );
  const todayActiveRawSales = activeRawSales.filter((r) =>
    r.createdAt.startsWith(todayPrefix)
  );
  const scopeRawSales =
    todayActiveRawSales.length > 0 ? todayActiveRawSales : activeRawSales;
  for (const rawSale of scopeRawSales) {
    revenueLkr += roundCurrencyLkr(rawSale.totalAmountLkr);
    cogsLkr += roundCurrencyLkr(rawSale.cogsLkr);
  }

  const todayExpenses = state.expenses
    .filter((e) => e.includeInPnl && e.date >= todayPrefix)
    .reduce((s, e) => s + roundCurrencyLkr(e.amountLkr), 0);
  const todaySalaries = state.payrollRecords
    .filter((p) => p.kind !== "Advance" && p.date >= todayPrefix)
    .reduce((s, p) => s + roundCurrencyLkr(p.grossAmountLkr), 0);

  const todayCostsLkr = cogsLkr + todayExpenses + todaySalaries;

  return {
    todaySalesLkr: Math.max(0, revenueLkr),
    todayBottlesSold: Math.max(0, bottlesSold),
    todayLitersSold: Number((totalMlSold / VOLUME_SCALE).toFixed(2)),
    todayCogsLkr: cogsLkr,
    todayCostsLkr,
    todayNetLkr: Math.max(0, revenueLkr) - todayCostsLkr,
  };
}

export function calculateMonthlyPnl(
  state: Pick<
    MillState,
    "salesBills" | "saleReturns" | "expenses" | "payrollRecords" | "pnlOpeningBaseline"
  > & { rawMaterialSales?: MillState["rawMaterialSales"] }
) {
  const baseRevenue = state.pnlOpeningBaseline?.revenueLkr ?? 0;
  const baseCogs = state.pnlOpeningBaseline?.cogsLkr ?? 0;

  const activeBills = state.salesBills.filter((b) => b.status !== "Cancelled");
  const liveRevenue = activeBills.reduce((s, b) => s + b.totalAmountLkr, 0);
  const activeBillIds = new Set(activeBills.map((b) => b.id));
  const liveReturns = state.saleReturns
    .filter((r) => activeBillIds.has(r.saleId))
    .reduce((s, r) => s + r.refundAmountLkr, 0);

  const liveNetCogs = activeBills.reduce(
    (s, b) =>
      s +
      b.items.reduce(
        (lineSum, item) =>
          lineSum + Math.max(0, item.qty - item.returnedQty) * item.unitCostLkr,
        0
      ),
    0
  );

  const activeRawSales = (state.rawMaterialSales ?? []).filter(
    (r) => r.status !== "Cancelled"
  );
  const rawMaterialSalesRevenue = activeRawSales.reduce(
    (s, r) => s + roundCurrencyLkr(r.totalAmountLkr),
    0
  );
  const rawMaterialSalesCogs = activeRawSales.reduce(
    (s, r) => s + roundCurrencyLkr(r.cogsLkr),
    0
  );

  const oilSalesRevenue = Math.max(0, baseRevenue + liveRevenue - liveReturns);
  const salesRevenue = oilSalesRevenue + rawMaterialSalesRevenue;
  const cogs = Math.max(0, baseCogs + liveNetCogs + rawMaterialSalesCogs);
  const grossProfit = salesRevenue - cogs;

  const operatingExpenses = state.expenses
    .filter((e) => e.includeInPnl)
    .reduce((s, e) => s + roundCurrencyLkr(e.amountLkr), 0);

  const employeeSalaries = state.payrollRecords
    .filter((p) => p.kind !== "Advance")
    .reduce((s, p) => s + roundCurrencyLkr(p.grossAmountLkr), 0);

  const netProfit = grossProfit - operatingExpenses - employeeSalaries;
  const marginPercent =
    salesRevenue > 0 ? Number(((netProfit / salesRevenue) * 100).toFixed(1)) : 0;

  return {
    oilSalesRevenue,
    rawMaterialSalesRevenue,
    salesRevenue,
    cogs,
    grossProfit,
    operatingExpenses,
    employeeSalaries,
    netProfit,
    marginPercent,
  };
}

export function calculateSalesPeriodSummary(
  state: Pick<
    MillState,
    | "salesBills"
    | "saleReturns"
    | "expenses"
    | "payrollRecords"
    | "weeklySalesBaseline"
    | "pnlOpeningBaseline"
  > & { rawMaterialSales?: MillState["rawMaterialSales"] },
  period: "daily" | "weekly" | "monthly",
  todayPrefix: string
) {
  const today = calculateTodayMetrics(state, todayPrefix);

  if (period === "daily") {
    return {
      label: "Today (Daily sales)",
      revenue: today.todaySalesLkr,
      bottles: today.todayBottlesSold,
      liters: today.todayLitersSold,
    };
  }

  if (period === "weekly") {
    const baseRev = state.weeklySalesBaseline.reduce((s, d) => s + d.salesLkr, 0);
    const baseBtl = state.weeklySalesBaseline.reduce((s, d) => s + d.bottles, 0);
    // Estimate prior-day average bottle volume from actual sold average if available
    const avgLitersPerBottle =
      today.todayBottlesSold > 0
        ? today.todayLitersSold / today.todayBottlesSold
        : 0.72;
    return {
      label: "Last 7 days (Weekly sales)",
      revenue: baseRev + today.todaySalesLkr,
      bottles: baseBtl + today.todayBottlesSold,
      liters: Number((baseBtl * avgLitersPerBottle + today.todayLitersSold).toFixed(2)),
    };
  }

  const pnl = calculateMonthlyPnl(state);
  // Sum actual active net sold bottles & liters across recorded sales bills
  let recordedBottles = 0;
  let recordedMl = 0;
  for (const bill of state.salesBills) {
    if (bill.status === "Cancelled") continue;
    for (const item of bill.items) {
      const netQty = Math.max(0, item.qty - item.returnedQty);
      recordedBottles += netQty;
      recordedMl += netQty * litersToMl(item.litersPerBottle);
    }
  }
  const recordedLiters = recordedMl / VOLUME_SCALE;
  const recordedRevenue = state.salesBills
    .filter((b) => b.status !== "Cancelled")
    .reduce((s, b) => s + Math.max(0, b.totalAmountLkr - (b.totalRefundedLkr ?? 0)), 0);

  const avgPricePerBottle =
    recordedBottles > 0 && recordedRevenue > 0 ? recordedRevenue / recordedBottles : 820;
  const avgPricePerLiter =
    recordedLiters > 0 && recordedRevenue > 0 ? recordedRevenue / recordedLiters : 880;
  const baseRev = state.pnlOpeningBaseline?.revenueLkr ?? 0;

  return {
    label: "Current month (Monthly sales)",
    revenue: pnl.salesRevenue,
    bottles: recordedBottles + Math.round(baseRev / avgPricePerBottle),
    liters: Number((recordedLiters + baseRev / avgPricePerLiter).toFixed(2)),
  };
}
