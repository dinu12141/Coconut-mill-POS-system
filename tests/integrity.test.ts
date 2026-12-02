import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateBottlingMetrics,
  calculateCashBalance,
  calculateMonthlyPnl,
  calculateProductionMetrics,
  calculateProportionalRefundLkr,
  calculatePurchaseTotals,
  calculateSaleTotals,
} from "../src/lib/accounting";
import {
  applyAddExpense,
  applyBottlingTransfer,
  applyCancelPurchase,
  applyCancelRawMaterialSale,
  applyCancelSale,
  applyCompleteSale,
  applyConfirmPurchase,
  applyOilStockAdjustment,
  applyProcessSaleReturn,
  applyProductionBatch,
  applyRecordPayroll,
  applyRecordRawMaterialSale,
  applySettleSupplierPayable,
  applyUpdateProductPrice,
  applyUpdatePurchaseRate,
  type TransitionContext,
} from "../src/store/domainTransitions";
import { INITIAL_MILL_STATE } from "../src/store/seedData";
import { claimClientTxnId } from "../src/store/securityGuards";
import type { MillState } from "../src/types/system";

function createTestFixtureState(): MillState {
  const cloned = structuredClone(INITIAL_MILL_STATE);
  return {
    ...cloned,
    isAuthenticated: true,
    salesBills: [],
    saleReturns: [],
    purchaseBills: [],
    productionBatches: [],
    bottlingRecords: [],
    stockLedger: [],
    expenses: [],
    payrollRecords: [],
    cashEntries: [
      {
        id: "cash-open",
        type: "inflow",
        source: "Opening Float",
        description: "Test opening float",
        amountLkr: 50000,
        user: "Tester",
        timestamp: "2026-12-02 07:00",
      },
    ],
    pnlOpeningBaseline: { revenueLkr: 0, cogsLkr: 0 },
  };
}

let seq = 1;
function makeCtx(overrides: Partial<TransitionContext> = {}): TransitionContext {
  return {
    user: "Nimal Perera",
    role: "Admin",
    timestamp: "2026-12-02 10:00",
    todayDate: "2026-12-02",
    isOffline: false,
    uid: (prefix) => `${prefix}-t${seq++}`,
    ...overrides,
  };
}

test("1. Fixed-point sales calculations, discounts, and pro-rata returns prevent over-refund", () => {
  // 0.1 + 0.2 style float safety & discount arithmetic
  const calc = calculateSaleTotals(
    [
      {
        productId: "sku-250",
        sizeLabel: "250 ml",
        barcode: "200000000025",
        litersPerBottle: 0.25,
        qty: 3,
        unitPriceLkr: 250,
        unitCostLkr: 138,
      },
      {
        productId: "sku-500",
        sizeLabel: "500 ml",
        barcode: "200000000050",
        litersPerBottle: 0.5,
        qty: 1,
        unitPriceLkr: 470,
        unitCostLkr: 265,
      },
    ],
    120 // Rs. 120 discount on Rs. 1,220 subtotal -> Rs. 1,100 payable
  );

  assert.equal(calc.ok, true);
  assert.equal(calc.subtotalLkr, 1220);
  assert.equal(calc.discountLkr, 120);
  assert.equal(calc.totalAmountLkr, 1100);
  assert.equal(calc.totalBottles, 4);
  assert.equal(calc.totalLiters, 1.25);

  // Discount exceeding subtotal rejected
  const badDisc = calculateSaleTotals(
    [
      {
        productId: "sku-250",
        sizeLabel: "250 ml",
        barcode: "200000000025",
        litersPerBottle: 0.25,
        qty: 1,
        unitPriceLkr: 250,
        unitCostLkr: 138,
      },
    ],
    300
  );
  assert.equal(badDisc.ok, false);

  // Store-level sale -> proportional return does not over-refund discount
  const state0 = createTestFixtureState();
  const resSale = applyCompleteSale(
    state0,
    {
      clientTxnId: "sale-disc-1",
      items: [{ productId: "sku-1l", qty: 2 }], // 2 x 900 = 1800, discount 180 -> net 1620 (90% paid)
      customerLabel: "Discount Buyer",
      paymentMethod: "Cash",
      discountLkr: 180,
      tenderedLkr: 2000,
    },
    makeCtx()
  );
  assert.equal(resSale.ok, true);
  assert.equal(resSale.data?.totalAmountLkr, 1620);
  assert.equal(resSale.data?.changeLkr, 380);

  const bill = resSale.nextState.salesBills[0];
  const proportionalRefund = calculateProportionalRefundLkr(bill, bill.items[0], 1);
  assert.equal(proportionalRefund, 810); // Half of Rs. 1,620 paid, NOT Rs. 900!
});

test("2. Negative stock prevention & atomic rollback leave zero partial state on failure", () => {
  const state0 = createTestFixtureState();
  const initialCash = calculateCashBalance(state0.cashEntries);
  const initialBulkL = state0.bulkOilL; // 80 L

  // Overselling bulk oil capacity rejected atomically (17 x 5L = 85L > 80L)
  const oversell = applyCompleteSale(
    state0,
    {
      items: [{ productId: "sku-5l", qty: 17 }],
      customerLabel: "Test",
      paymentMethod: "Cash",
      tenderedLkr: 100000,
    },
    makeCtx()
  );
  assert.equal(oversell.ok, false);
  assert.equal(state0.bulkOilL, initialBulkL);
  assert.equal(calculateCashBalance(state0.cashEntries), initialCash);

  // Stock adjustment below zero rejected
  const negBulk = applyOilStockAdjustment(
    state0,
    { target: "bulk", deltaAmount: -(state0.bulkOilL + 1), reason: "Too big deduction" },
    makeCtx()
  );
  assert.equal(negBulk.ok, false);

  // Production exceeding raw material stock rejected
  const amuPol = state0.rawMaterials.find((m) => m.id === "amu-pol")!;
  const overProd = applyProductionBatch(
    state0,
    {
      materialId: "amu-pol",
      consumedKg: amuPol.stockKg + 5,
      actualOilOutputL: 20,
      byProductKg: 10,
      byProductName: "Poonac",
      processingCostLkr: 1000,
      lossKg: 2,
    },
    makeCtx()
  );
  assert.equal(overProd.ok, false);

  // Bottling beyond available bulk oil rejected
  const overBottle = applyBottlingTransfer(
    state0,
    { productId: "sku-5l", bottlesCount: 100 }, // 500 L > 80 L available
    makeCtx()
  );
  assert.equal(overBottle.ok, false);
});

test("3. Purchase decimal weights avoid float drift and maintain supplier balances", () => {
  // 100.3 - 5.1 in IEEE-754 is 95.19999999999999; fixed-point gives exact 95.2
  const calc = calculatePurchaseTotals(100.3, 5.1, 115);
  assert.equal(calc.ok, true);
  assert.equal(calc.netWeightKg, 95.2);
  assert.equal(calc.totalAmountLkr, 10948); // 95.2 * 115 exact = 10948

  const state0 = createTestFixtureState();
  const supBefore = state0.suppliers.find((s) => s.id === "sup-1")!.payableBalanceLkr;
  const matBefore = state0.rawMaterials.find((m) => m.id === "amu-pol")!.stockKg;

  const purRes = applyConfirmPurchase(
    state0,
    {
      clientTxnId: "pur-credit-1",
      supplierId: "sup-1",
      materialId: "amu-pol",
      grossWeightKg: 100.3,
      tareWeightKg: 5.1,
      ratePerKg: 115,
      paymentMethod: "Credit",
      reference: "Credit lorry load",
    },
    makeCtx()
  );
  assert.equal(purRes.ok, true);
  const sAfter = purRes.nextState;
  assert.equal(sAfter.rawMaterials.find((m) => m.id === "amu-pol")!.stockKg, matBefore + 95.2);
  assert.equal(
    sAfter.suppliers.find((s) => s.id === "sup-1")!.payableBalanceLkr,
    supBefore + 10948
  );

  // Supplier settlement deducts payable and cash drawer accurately
  const payRes = applySettleSupplierPayable(
    sAfter,
    { supplierId: "sup-1", amountLkr: 5000 },
    makeCtx()
  );
  assert.equal(payRes.ok, true);
  assert.equal(
    payRes.nextState.suppliers.find((s) => s.id === "sup-1")!.payableBalanceLkr,
    supBefore + 10948 - 5000
  );
  assert.equal(calculateCashBalance(payRes.nextState.cashEntries), 50000 - 5000);
});

test("4. Production & Bottling conserve mass/oil volume and reject impossible yields", () => {
  const state0 = createTestFixtureState();
  const bulkBefore = state0.bulkOilL; // 80 L
  const packedBeforeMl = state0.products.reduce(
    (sum, p) => sum + p.stockBottles * Math.round(p.litersPerBottle * 1000),
    0
  );

  // Impossible mass balance: 40 kg poonac + 15 kg loss > 50 kg consumed
  const badProd = calculateProductionMetrics({
    consumedKg: 50,
    actualOilOutputL: 20,
    byProductKg: 40,
    lossKg: 15,
    materialAvgCostPerKg: 125,
    processingCostLkr: 1500,
    existingBulkOilL: bulkBefore,
    existingBulkCostPerLiterLkr: 510,
  });
  assert.equal(badProd.ok, false);

  // Valid production batch
  const kopBefore = state0.rawMaterials.find((m) => m.id === "koppara")!.stockKg;
  const prodRes = applyProductionBatch(
    state0,
    {
      materialId: "koppara",
      consumedKg: 50,
      actualOilOutputL: 30,
      byProductKg: 17,
      byProductName: "Coconut Poonac",
      processingCostLkr: 1500,
      lossKg: 3,
    },
    makeCtx()
  );
  assert.equal(prodRes.ok, true);
  assert.equal(prodRes.nextState.rawMaterials.find((m) => m.id === "koppara")!.stockKg, kopBefore - 50);
  assert.equal(prodRes.nextState.bulkOilL, bulkBefore + 30);

  // Bottling 40 x 500ml transfers 20 L from bulk to packed; total oil remains constant
  const botCalc = calculateBottlingMetrics({
    bottlesCount: 40,
    litersPerBottle: 0.5,
    availableBulkOilL: prodRes.nextState.bulkOilL,
    bulkCostPerLiterLkr: prodRes.nextState.bulkOilCostPerLiterLkr,
    existingBottles: 14,
    existingUnitCostLkr: 265,
  });
  assert.equal(botCalc.ok, true);
  assert.equal(botCalc.litersTransferred, 20);
  assert.equal(botCalc.remainingBulkOilL, 90);

  const botRes = applyBottlingTransfer(
    prodRes.nextState,
    { productId: "sku-500", bottlesCount: 40 },
    makeCtx()
  );
  assert.equal(botRes.ok, true);
  assert.equal(botRes.nextState.bulkOilL, 90);
  const packedAfterMl = botRes.nextState.products.reduce(
    (sum, p) => sum + p.stockBottles * Math.round(p.litersPerBottle * 1000),
    0
  );
  // Bulk increased +30L in production, then bottling shifted 20L -> Total oil = (80 + 30) + packedBefore
  assert.equal(
    Math.round(botRes.nextState.bulkOilL * 1000) + packedAfterMl,
    Math.round((bulkBefore + 30) * 1000) + packedBeforeMl
  );
});

test("5. Duplicate clientTxnId blocked while separate identical sales both succeed", () => {
  const posted = new Set<string>();
  assert.equal(claimClientTxnId(posted, "sale-dup-1").ok, true);
  assert.equal(claimClientTxnId(posted, "sale-dup-1").ok, false);

  const state0 = createTestFixtureState();
  const s1 = applyCompleteSale(
    state0,
    {
      clientTxnId: "txn-A",
      items: [{ productId: "sku-1l", qty: 1 }],
      customerLabel: "Walk-in",
      paymentMethod: "Cash",
      tenderedLkr: 1000,
    },
    makeCtx()
  );
  assert.equal(s1.ok, true);

  // Repeating txn-A fails
  const dup = applyCompleteSale(
    s1.nextState,
    {
      clientTxnId: "txn-A",
      items: [{ productId: "sku-1l", qty: 1 }],
      customerLabel: "Walk-in",
      paymentMethod: "Cash",
      tenderedLkr: 1000,
    },
    makeCtx()
  );
  assert.equal(dup.ok, false);

  // Distinct txn-B succeeds
  const s2 = applyCompleteSale(
    s1.nextState,
    {
      clientTxnId: "txn-B",
      items: [{ productId: "sku-1l", qty: 1 }],
      customerLabel: "Walk-in",
      paymentMethod: "Cash",
      tenderedLkr: 1000,
    },
    makeCtx()
  );
  assert.equal(s2.ok, true);
  assert.equal(s2.nextState.salesBills.length, 2);
});

test("6. Sale & Purchase cancellations reverse stock/cash safely and prevent double-void or consumed-stock void", () => {
  const state0 = createTestFixtureState();
  const bulkBefore = state0.bulkOilL; // 80 L

  // Post cash sale of 3 x 1L (3 x 900 = Rs. 2,700) -> bulk drops to 77 L
  const saleRes = applyCompleteSale(
    state0,
    {
      clientTxnId: "sale-void-test",
      items: [{ productId: "sku-1l", qty: 3 }],
      customerLabel: "Void Customer",
      paymentMethod: "Cash",
      tenderedLkr: 3000,
    },
    makeCtx()
  );
  assert.equal(saleRes.ok, true);
  assert.equal(saleRes.nextState.bulkOilL, bulkBefore - 3);
  let cur = saleRes.nextState;
  const billId = saleRes.data!.id;

  // Return 1 bottle first (Cash refund Rs. 900) -> bulk restores to 78 L
  const retRes = applyProcessSaleReturn(
    cur,
    {
      saleId: billId,
      productId: "sku-1l",
      qtyToReturn: 1,
      refundMethod: "Cash",
      reason: "Damaged bottle seal",
    },
    makeCtx()
  );
  assert.equal(retRes.ok, true);
  assert.equal(retRes.nextState.bulkOilL, bulkBefore - 2);
  cur = retRes.nextState;

  // Void remaining sale -> restores remaining 2 L to bulk & reverses remaining Rs. 1,800 cash
  const voidRes = applyCancelSale(
    cur,
    { saleId: billId, reason: "Customer cancelled remaining order" },
    makeCtx()
  );
  assert.equal(voidRes.ok, true);
  cur = voidRes.nextState;
  assert.equal(cur.bulkOilL, bulkBefore);
  assert.equal(calculateCashBalance(cur.cashEntries), 50000); // Float completely restored!
  assert.equal(cur.salesBills[0].status, "Cancelled");

  // Re-voiding same sale blocked
  assert.equal(
    applyCancelSale(cur, { saleId: billId, reason: "Second attempt" }, makeCtx()).ok,
    false
  );

  // Purchase cancellation blocked when material already consumed below netWeightKg
  const emptyMaterialState: MillState = {
    ...state0,
    rawMaterials: state0.rawMaterials.map((m) =>
      m.id === "dc-coconut" ? { ...m, stockKg: 0 } : m
    ),
  };
  const pur1 = applyConfirmPurchase(
    emptyMaterialState,
    {
      supplierId: "sup-2",
      materialId: "dc-coconut",
      grossWeightKg: 50,
      tareWeightKg: 0,
      ratePerKg: 90,
      paymentMethod: "Cash",
      reference: "Lot 1",
    },
    makeCtx()
  );
  assert.equal(pur1.ok, true);
  const pBill = pur1.data!;

  // Consume 20 kg of that 50 kg in production -> only 30 kg remains
  const prodUse = applyProductionBatch(
    pur1.nextState,
    {
      materialId: "dc-coconut",
      consumedKg: 20,
      actualOilOutputL: 10,
      byProductKg: 8,
      byProductName: "Cake",
      processingCostLkr: 500,
      lossKg: 2,
    },
    makeCtx()
  );
  assert.equal(prodUse.ok, true);

  // Attempting to cancel the 50 kg purchase must fail because only 30 kg remains
  const badPurVoid = applyCancelPurchase(
    prodUse.nextState,
    { purchaseId: pBill.id, reason: "Entered wrong rate" },
    makeCtx()
  );
  assert.equal(badPurVoid.ok, false);
});

test("7. P&L uses real transactions, excludes inventory-cost expenses and salary advances, and updates Cash Register", () => {
  let state = createTestFixtureState();

  // Cash sale: 4 x 1L (Revenue 3600, COGS 4 * 510 bulk cost = 2040 -> Gross profit 1560)
  const s = applyCompleteSale(
    state,
    {
      items: [{ productId: "sku-1l", qty: 4 }],
      customerLabel: "Walk-in",
      paymentMethod: "Cash",
      tenderedLkr: 4000,
    },
    makeCtx()
  );
  assert.equal(s.ok, true);
  state = s.nextState;

  // Operating expense included in P&L (Electricity Cash Rs. 500)
  const e1 = applyAddExpense(
    state,
    {
      categoryId: "cat-elec",
      description: "Daily power",
      amountLkr: 500,
      paymentMethod: "Cash",
      includeInPnl: true,
    },
    makeCtx()
  );
  assert.equal(e1.ok, true);
  state = e1.nextState;

  // Bottle purchase excluded from P&L to avoid COGS double-counting (Bank Transfer Rs. 1,200)
  const e2 = applyAddExpense(
    state,
    {
      categoryId: "cat-bottle",
      description: "Empty PET bottles",
      amountLkr: 1200,
      paymentMethod: "Bank Transfer",
      includeInPnl: false,
    },
    makeCtx()
  );
  assert.equal(e2.ok, true);
  state = e2.nextState;

  // Staff salary payment (Gross 1000, settling 300 advance -> Net cash 700, P&L expense = 1000)
  const p1 = applyRecordPayroll(
    state,
    {
      staffId: "stf-1", // has 5000 advance
      kind: "Daily Wage",
      grossAmountLkr: 1000,
      settleAdvance: true,
      advanceSettleAmountLkr: 300,
      note: "Shift pay",
    },
    makeCtx()
  );
  assert.equal(p1.ok, true);
  state = p1.nextState;

  // Cash advance given (Rs. 400): Cash outflow 400, P&L salary expense = 0
  const p2 = applyRecordPayroll(
    state,
    {
      staffId: "stf-2",
      kind: "Advance",
      grossAmountLkr: 400,
      settleAdvance: false,
      note: "Mid-month advance",
    },
    makeCtx()
  );
  assert.equal(p2.ok, true);
  state = p2.nextState;

  const pnl = calculateMonthlyPnl(state);
  assert.equal(pnl.salesRevenue, 3600);
  assert.equal(pnl.cogs, 2040);
  assert.equal(pnl.grossProfit, 1560);
  assert.equal(pnl.operatingExpenses, 500);
  assert.equal(pnl.employeeSalaries, 1000);
  assert.equal(pnl.netProfit, 60); // 1560 - 500 - 1000

  // Cash balance: 50000 + 3600 (sale) - 500 (cash exp) - 700 (net wage) - 400 (advance) = 52000
  assert.equal(calculateCashBalance(state.cashEntries), 52000);
});

test("8. Historical bills stay immutable when prices change, malformed inputs fail, and audit trail records diffs", () => {
  let state = createTestFixtureState();

  const pur = applyConfirmPurchase(
    state,
    {
      supplierId: "sup-1",
      materialId: "amu-pol",
      grossWeightKg: 10,
      tareWeightKg: 0,
      ratePerKg: 115,
      paymentMethod: "Cash",
      reference: "Rate check",
    },
    makeCtx()
  );
  assert.equal(pur.ok, true);
  state = pur.nextState;

  const rateUp = applyUpdatePurchaseRate(state, "amu-pol", 140, makeCtx());
  assert.equal(rateUp.ok, true);
  state = rateUp.nextState;
  // Historical bill keeps original rate 115
  assert.equal(state.purchaseBills[0].ratePerKg, 115);

  const priceUp = applyUpdateProductPrice(state, "sku-1l", 950, makeCtx());
  assert.equal(priceUp.ok, true);
  state = priceUp.nextState;
  const priceAudit = state.auditLogs[0];
  assert.equal(priceAudit.action, "PRODUCT_PRICE_UPDATED");
  assert.equal(priceAudit.previousValues?.priceLkr, 900);
  assert.equal(priceAudit.updatedValues?.priceLkr, 950);

  // NaN / Infinity / zero rejected cleanly
  assert.equal(
    applyConfirmPurchase(
      state,
      {
        supplierId: "sup-1",
        materialId: "amu-pol",
        grossWeightKg: Number.NaN,
        tareWeightKg: 0,
        ratePerKg: 140,
        paymentMethod: "Cash",
        reference: "Invalid",
      },
      makeCtx()
    ).ok,
    false
  );
  assert.equal(
    applyAddExpense(
      state,
      {
        categoryId: "cat-elec",
        description: "Invalid",
        amountLkr: Number.POSITIVE_INFINITY,
        paymentMethod: "Cash",
      },
      makeCtx()
    ).ok,
    false
  );
});

test("9. Bulk oil deducts by bottle volume and raw material buy/sell updates stock, cash, and real P&L", () => {
  let state = createTestFixtureState();
  const initialBulk = state.bulkOilL; // 80 L
  const amuBefore = state.rawMaterials.find((m) => m.id === "amu-pol")!.stockKg; // 85 kg

  // 1. Sell 2 x 500ml (1L) + 1 x 2L (2L) = 3.00 L deducted directly from bulkOilL
  const oilSale = applyCompleteSale(
    state,
    {
      clientTxnId: "bulk-bottle-sale-1",
      items: [
        { productId: "sku-500", qty: 2 },
        { productId: "sku-2l", qty: 1 },
      ],
      customerLabel: "Bottle Customer",
      paymentMethod: "Cash",
      tenderedLkr: 3000,
    },
    makeCtx()
  );
  assert.equal(oilSale.ok, true);
  state = oilSale.nextState;
  assert.equal(state.bulkOilL, initialBulk - 3);

  // 2. Buy 100 kg Amu pol -> stock increases (+100 kg) and Cash decreases (-11,500)
  const pur = applyConfirmPurchase(
    state,
    {
      clientTxnId: "raw-buy-1",
      walkInSupplierName: "Kamal",
      materialId: "amu-pol",
      grossWeightKg: 100,
      tareWeightKg: 0,
      ratePerKg: 115,
      paymentMethod: "Cash",
      reference: "Mill gate",
    },
    makeCtx()
  );
  assert.equal(pur.ok, true);
  state = pur.nextState;
  assert.equal(state.rawMaterials.find((m) => m.id === "amu-pol")!.stockKg, amuBefore + 100);

  // 3. Sell 30 kg Amu pol at Rs. 150/kg Cash -> stock decreases (-30 kg), Cash & P&L increase (+4,500)
  const rawSale = applyRecordRawMaterialSale(
    state,
    {
      clientTxnId: "raw-sell-1",
      materialId: "amu-pol",
      qtyKg: 30,
      ratePerKg: 150,
      buyerLabel: "Wholesale Market",
      paymentMethod: "Cash",
      note: "Sold fresh coconuts",
    },
    makeCtx()
  );
  assert.equal(rawSale.ok, true);
  state = rawSale.nextState;
  assert.equal(state.rawMaterials.find((m) => m.id === "amu-pol")!.stockKg, amuBefore + 70);

  // Overselling raw material blocked
  const overRaw = applyRecordRawMaterialSale(
    state,
    {
      materialId: "amu-pol",
      qtyKg: 500,
      ratePerKg: 150,
      buyerLabel: "Too Much",
      paymentMethod: "Cash",
    },
    makeCtx()
  );
  assert.equal(overRaw.ok, false);

  const pnl = calculateMonthlyPnl(state);
  assert.equal(pnl.oilSalesRevenue, 2690); // 2*470 + 1750
  assert.equal(pnl.rawMaterialSalesRevenue, 4500);
  assert.equal(pnl.salesRevenue, 7190);
  // Cash: 50000 + 2690 (oil) - 11500 (buy amu pol) + 4500 (sell amu pol) = 45690
  assert.equal(calculateCashBalance(state.cashEntries), 45690);

  // 4. Void raw sale -> stock restored & cash reversed
  const voidRaw = applyCancelRawMaterialSale(
    state,
    { rawSaleId: rawSale.data!.id, reason: "Buyer cancelled pickup" },
    makeCtx()
  );
  assert.equal(voidRaw.ok, true);
  state = voidRaw.nextState;
  assert.equal(state.rawMaterials.find((m) => m.id === "amu-pol")!.stockKg, amuBefore + 100);
  assert.equal(calculateCashBalance(state.cashEntries), 50000 + 2690 - 11500);
});
