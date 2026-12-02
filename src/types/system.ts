import type { SyncQueueItem } from "@/lib/syncEngine";

export type UserRole = "Admin" | "Manager" | "Cashier" | "Staff";

export type NavRouteId =
  | "overview"
  | "sales-pos"
  | "purchasing"
  | "oil-stock"
  | "raw-materials"
  | "products-prices"
  | "sales-history"
  | "suppliers"
  | "expenses"
  | "staff-payroll"
  | "profit-loss"
  | "cash-register"
  | "reports"
  | "settings";

export type ScreenCode =
  | "01" | "02" | "03" | "04" | "05" | "06" | "07" | "08"
  | "09" | "10" | "11" | "12" | "13" | "14" | "15" | "16"
  | "17" | "18" | "19" | "20" | "21" | "22" | "23";

export interface ScreenRegistryEntry {
  no: ScreenCode;
  screen: string;
  functionDesc: string;
  route: NavRouteId;
  subView?: string;
  adminOnly?: boolean;
}

export interface NavItem {
  id: NavRouteId;
  label: string;
  description: string;
  roles: UserRole[];
  plannedScreens: string[];
}

export interface KpiMetric {
  id: string;
  label: string;
  value: string;
  subtext: string;
  accent?: "default" | "gold" | "primary";
}

export interface DailySalesPoint {
  day: string;
  salesLkr: number;
  bottles: number;
  isCurrent?: boolean;
}

export interface InventoryOverviewRow {
  id: string;
  name: string;
  quantity: string;
  category: "raw" | "oil";
}

// --- Domain Entities ---

export type MaterialId = "amu-pol" | "dc-coconut" | "koppara";

export interface RawMaterial {
  id: MaterialId;
  name: string;
  sinhalaName: string;
  stockKg: number;
  currentRatePerKg: number;
  avgCostPerKg?: number;
  receivedTodayKg: number;
  lowStockThresholdKg: number;
}

export interface PurchaseRateHistoryEntry {
  id: string;
  materialId: MaterialId;
  materialName: string;
  oldRate: number;
  newRate: number;
  changedBy: string;
  changedAt: string;
}

export interface BottleProduct {
  id: string;
  sizeLabel: string;
  litersPerBottle: number;
  barcode: string;
  priceLkr: number;
  costPerBottleLkr: number;
  stockBottles: number;
  lowStockThreshold: number;
}

export interface PriceHistoryEntry {
  id: string;
  productId: string;
  sizeLabel: string;
  oldPrice: number;
  newPrice: number;
  changedBy: string;
  changedAt: string;
}

export interface Supplier {
  id: string;
  code: string;
  name: string;
  phone: string;
  village: string;
  payableBalanceLkr: number;
}

export type PaymentMethod = "Cash" | "Card" | "Bank Transfer" | "Credit";

export interface PurchaseBill {
  id: string;
  clientTxnId?: string;
  billNumber: string;
  supplierId: string;
  supplierName: string;
  supplierCode: string;
  materialId: MaterialId;
  materialName: string;
  grossWeightKg: number;
  tareWeightKg: number;
  netWeightKg: number;
  ratePerKg: number;
  totalAmountLkr: number;
  paymentMethod: "Cash" | "Credit";
  reference: string;
  status?: "Completed" | "Cancelled";
  cancelledAt?: string;
  cancelledBy?: string;
  cancellationReason?: string;
  createdBy: string;
  createdAt: string;
}

export interface ProductionBatch {
  id: string;
  batchRef: string;
  materialId: MaterialId;
  materialName: string;
  consumedKg: number;
  actualOilOutputL: number;
  byProductKg: number;
  byProductName: string;
  processingCostLkr: number;
  lossKg: number;
  yieldPercent: number;
  costPerLiterLkr?: number;
  createdBy: string;
  createdAt: string;
}

export interface BottlingRecord {
  id: string;
  productId: string;
  sizeLabel: string;
  bottlesCount: number;
  litersTransferred: number;
  createdBy: string;
  createdAt: string;
}

export type StockMovementType =
  | "bottling_transfer"
  | "finished_goods_sale"
  | "production_output"
  | "stock_adjustment"
  | "sale_return"
  | "sale_cancellation";

export interface StockLedgerEntry {
  id: string;
  type: StockMovementType;
  description: string;
  bulkDeltaL: number;
  packedDeltaL: number;
  bottlesDelta: number;
  reason: string;
  user: string;
  timestamp: string;
}

export interface SaleLineItem {
  productId: string;
  sizeLabel: string;
  barcode: string;
  litersPerBottle: number;
  qty: number;
  unitPriceLkr: number;
  unitCostLkr: number;
  lineTotalLkr: number;
  returnedQty: number;
}

export interface SaleBill {
  id: string;
  clientTxnId?: string;
  billNumber: string;
  customerLabel: string;
  items: SaleLineItem[];
  totalBottles: number;
  totalLiters: number;
  subtotalLkr?: number;
  discountLkr?: number;
  totalAmountLkr: number;
  totalRefundedLkr?: number;
  totalCogsLkr: number;
  paymentMethod: "Cash" | "Card" | "Bank Transfer";
  tenderedLkr: number;
  changeLkr: number;
  status: "Completed" | "Partial Return" | "Returned" | "Cancelled";
  cancelledAt?: string;
  cancelledBy?: string;
  cancellationReason?: string;
  reprintCount: number;
  cashierName: string;
  createdAt: string;
}

export interface RawMaterialSale {
  id: string;
  clientTxnId?: string;
  billNumber: string;
  materialId: MaterialId;
  materialName: string;
  qtyKg: number;
  ratePerKg: number;
  totalAmountLkr: number;
  cogsLkr: number;
  buyerLabel: string;
  paymentMethod: "Cash" | "Card" | "Bank Transfer";
  note: string;
  status: "Completed" | "Cancelled";
  cancelledAt?: string;
  cancelledBy?: string;
  cancellationReason?: string;
  recordedBy: string;
  createdAt: string;
}

export interface SaleReturnRecord {
  id: string;
  saleId: string;
  billNumber: string;
  productId: string;
  sizeLabel: string;
  qtyReturned: number;
  refundAmountLkr: number;
  refundMethod: "Cash" | "Store Credit";
  reason: string;
  processedBy: string;
  createdAt: string;
}

export interface ExpenseCategory {
  id: string;
  name: string;
  includeInPnl: boolean;
}

export interface ExpenseEntry {
  id: string;
  categoryId: string;
  categoryName: string;
  description: string;
  amountLkr: number;
  paymentMethod: "Cash" | "Bank Transfer";
  includeInPnl: boolean;
  recordedBy: string;
  date: string;
}

export interface StaffMember {
  id: string;
  name: string;
  roleTitle: string;
  payType: "Monthly" | "Daily";
  baseRateLkr: number;
  advanceBalanceLkr: number;
}

export interface PayrollRecord {
  id: string;
  staffId: string;
  staffName: string;
  kind:
    | "Monthly Salary"
    | "Daily Wage"
    | "Overtime"
    | "Allowance"
    | "Advance"
    | "Salary Payment";
  grossAmountLkr: number;
  advanceDeductedLkr: number;
  netPaidLkr: number;
  note: string;
  recordedBy: string;
  date: string;
}

export interface CashRegisterEntry {
  id: string;
  type: "inflow" | "outflow";
  source:
    | "Opening Float"
    | "Cash Sale"
    | "Raw Material Sale"
    | "Raw Sale Void"
    | "Coconut Purchase"
    | "Purchase Reversal"
    | "Expense"
    | "Supplier Payment"
    | "Payroll"
    | "Sale Refund"
    | "Sale Cancellation"
    | "Manual Adjustment";
  description: string;
  amountLkr: number;
  user: string;
  timestamp: string;
}

export interface AuditLogEntry {
  id: string;
  action: string;
  detail: string;
  user: string;
  role: UserRole;
  timestamp: string;
  txnId?: string;
  txnType?: string;
  previousValues?: Record<string, string | number | boolean>;
  updatedValues?: Record<string, string | number | boolean>;
  reason?: string;
}

export type BillFontSize = "compact" | "standard" | "large";
export type BillDividerStyle = "dashed" | "solid" | "none";
export type BillTextAlign = "center" | "left";

export interface HardwareSettings {
  shopName: string;
  shopAddress: string;
  shopPhone: string;
  scannerMode: "USB Keyboard Wedge (Enter)" | "Manual Entry";
  printerWidth: "80 mm Thermal" | "58 mm Thermal";
  autoPrintReceipt: boolean;
  labelPrinterEnabled: boolean;
  receiptHeaderTagline: string;
  receiptHeaderExtra: string;
  receiptHeaderAlign: BillTextAlign;
  saleBillTitle: string;
  purchaseBillTitle: string;
  showBillTitle: boolean;
  showHeaderContact: boolean;
  showDateTime: boolean;
  showPartyDetails: boolean;
  showCashierOrRef: boolean;
  showWeightBreakdown: boolean;
  showBarcode: boolean;
  showSignatureLine: boolean;
  billFontSize: BillFontSize;
  billDividerStyle: BillDividerStyle;
  receiptFooterLine1: string;
  receiptFooterLine2: string;
  receiptFooterLine3: string;
}

export interface MillState {
  isAuthenticated: boolean;
  currentUserName: string;
  role: UserRole;
  authMode?: "supabase" | "demo";
  sessionExpiresAt?: number;
  lastActivityAt?: number;
  bulkOilL: number;
  bulkOilCostPerLiterLkr: number;
  rawMaterials: RawMaterial[];
  purchaseRateHistory: PurchaseRateHistoryEntry[];
  products: BottleProduct[];
  priceHistory: PriceHistoryEntry[];
  suppliers: Supplier[];
  purchaseBills: PurchaseBill[];
  rawMaterialSales: RawMaterialSale[];
  productionBatches: ProductionBatch[];
  bottlingRecords: BottlingRecord[];
  stockLedger: StockLedgerEntry[];
  salesBills: SaleBill[];
  saleReturns: SaleReturnRecord[];
  expenseCategories: ExpenseCategory[];
  expenses: ExpenseEntry[];
  staff: StaffMember[];
  payrollRecords: PayrollRecord[];
  cashEntries: CashRegisterEntry[];
  auditLogs: AuditLogEntry[];
  hardware: HardwareSettings;
  weeklySalesBaseline: DailySalesPoint[];
  pnlOpeningBaseline?: {
    revenueLkr: number;
    cogsLkr: number;
  };
  syncOutbox: SyncQueueItem[];
  simulateOffline: boolean;
  lastBackupAt?: string;
  nextSaleSeq: number;
  nextPurchaseSeq: number;
  nextRawSaleSeq: number;
  nextBatchSeq: number;
}
