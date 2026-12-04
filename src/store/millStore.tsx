import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  calculateCashBalance,
  calculateMonthlyPnl,
  calculateTodayMetrics,
  roundWeightKg,
} from "@/lib/accounting";
import {
  clearSupabaseSession,
  getRememberMePreference,
  getSupabaseSession,
  isSessionValid,
  updateAdminCredentials,
} from "@/lib/authService";
import {
  getBackupEngineMeta,
  getTodayDateStr,
  normalizeMillState,
  parseBackupFile,
  runBackupRecoveryTest,
  runRollingBackup,
  saveAutoBackup,
  saveBackupEngineMeta,
  type BackupEngineMeta,
  type RecoveryTestResult,
} from "@/lib/backupRecovery";
import {
  hasActiveGoogleDriveToken,
  uploadDailyBackupToGoogleDrive,
} from "@/lib/googleDriveBackup";
import {
  captureError,
  captureSecurityEvent,
  redactSensitiveText,
} from "@/lib/monitoring";
import { type PermissionAction } from "@/lib/rbac";
import { flushSyncOutbox, syncMillSettingsToSupabase } from "@/lib/syncEngine";
import { createUniqueId } from "@/lib/utils";
import {
  sanitizeText,
  stripPrototypePollutionKeys,
  validatePositiveNumber,
  validateRequiredText,
} from "@/lib/validation";
import {
  applyAddCashAdjustment,
  applyAddExpense,
  applyAddSupplier,
  applyBottlingTransfer,
  applyCancelPurchase,
  applyCancelRawMaterialSale,
  applyCancelSale,
  applyCompleteSale,
  applyConfirmPurchase,
  applyCreateBottleProduct,
  applyOilStockAdjustment,
  applyProcessSaleReturn,
  applyProductionBatch,
  applyRecordPayroll,
  applyRecordRawMaterialSale,
  applySettleSupplierPayable,
  applyUpdateProductPrice,
  applyUpdatePurchaseRate,
  type TransitionContext,
  type TransitionResult,
} from "@/store/domainTransitions";
import { authorizeMutation, claimClientTxnId } from "@/store/securityGuards";
import { INITIAL_MILL_STATE } from "@/store/seedData";
import type {
  BottleProduct,
  HardwareSettings,
  MaterialId,
  MillState,
  PayrollRecord,
  PurchaseBill,
  RawMaterialSale,
  SaleBill,
  UserRole,
} from "@/types/system";

const STORAGE_KEY = "ceylon_oil_mill_store_v1";

function nowStamp(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

function todayDate(): string {
  return nowStamp().slice(0, 10);
}

function uid(prefix: string): string {
  return createUniqueId(prefix);
}

interface CartLineInput {
  productId: string;
  qty: number;
}

interface ActionResult<T = undefined> {
  ok: boolean;
  error?: string;
  data?: T;
}

interface MillContextValue {
  state: MillState;
  totalPackedOilL: number;
  totalOilStockL: number;
  totalRawMaterialsKg: number;
  todaySalesLkr: number;
  todayBottlesSold: number;
  cashBalanceLkr: number;
  monthlyPnl: {
    oilSalesRevenue: number;
    rawMaterialSalesRevenue: number;
    salesRevenue: number;
    cogs: number;
    grossProfit: number;
    operatingExpenses: number;
    employeeSalaries: number;
    netProfit: number;
    marginPercent: number;
  };
  login: (input: {
    userName: string;
    role: UserRole;
    authMode: "supabase" | "demo";
    sessionExpiresAt: number;
  }) => void;
  logout: (reason?: string) => void;
  sessionExpiredNotice: string | null;
  clearSessionExpiredNotice: () => void;
  recordAuthFailure: (identifier: string, reason: string) => void;
  recordUnauthorizedAccess: (target: string, reason?: string) => void;
  touchActivity: () => void;
  completeSale: (input: {
    clientTxnId?: string;
    items: CartLineInput[];
    customerLabel: string;
    paymentMethod: "Cash" | "Card" | "Bank Transfer";
    tenderedLkr: number;
    discountLkr?: number;
  }) => ActionResult<SaleBill>;
  markReceiptReprint: (saleId: string) => ActionResult;
  processSaleReturn: (input: {
    clientTxnId?: string;
    saleId: string;
    productId: string;
    qtyToReturn: number;
    refundMethod: "Cash" | "Store Credit";
    reason: string;
  }) => ActionResult;
  cancelSale: (input: {
    clientTxnId?: string;
    saleId: string;
    reason: string;
  }) => ActionResult;
  confirmPurchase: (input: {
    clientTxnId?: string;
    supplierId?: string;
    walkInSupplierName?: string;
    materialId: MaterialId;
    grossWeightKg: number;
    tareWeightKg: number;
    ratePerKg: number;
    paymentMethod: "Cash" | "Credit";
    reference: string;
  }) => ActionResult<PurchaseBill>;
  cancelPurchase: (input: {
    clientTxnId?: string;
    purchaseId: string;
    reason: string;
  }) => ActionResult;
  recordRawMaterialSale: (input: {
    clientTxnId?: string;
    materialId: MaterialId;
    qtyKg: number;
    ratePerKg: number;
    buyerLabel: string;
    paymentMethod: "Cash" | "Card" | "Bank Transfer";
    note?: string;
  }) => ActionResult<RawMaterialSale>;
  cancelRawMaterialSale: (input: {
    clientTxnId?: string;
    rawSaleId: string;
    reason: string;
  }) => ActionResult;
  updatePurchaseRate: (
    materialId: MaterialId,
    newRatePerKg: number,
    clientTxnId?: string
  ) => ActionResult;
  recordProductionBatch: (input: {
    clientTxnId?: string;
    materialId: MaterialId;
    consumedKg: number;
    actualOilOutputL: number;
    byProductKg: number;
    byProductName: string;
    processingCostLkr: number;
    lossKg: number;
  }) => ActionResult;
  recordBottlingTransfer: (input: {
    clientTxnId?: string;
    productId: string;
    bottlesCount: number;
  }) => ActionResult;
  adjustOilStock: (input: {
    clientTxnId?: string;
    target: "bulk" | string;
    deltaAmount: number;
    reason: string;
  }) => ActionResult;
  updateProductPrice: (
    productId: string,
    newPriceLkr: number,
    clientTxnId?: string
  ) => ActionResult;
  createBottleProduct: (input: {
    clientTxnId?: string;
    sizeLabel: string;
    litersPerBottle: number;
    priceLkr: number;
    barcode?: string;
    lowStockThreshold?: number;
  }) => ActionResult<BottleProduct>;
  addSupplier: (input: {
    clientTxnId?: string;
    name: string;
    phone: string;
    village: string;
  }) => ActionResult;
  settleSupplierPayable: (input: {
    clientTxnId?: string;
    supplierId: string;
    amountLkr: number;
  }) => ActionResult;
  addExpenseCategory: (
    name: string,
    includeInPnl: boolean,
    clientTxnId?: string
  ) => ActionResult;
  addExpense: (input: {
    clientTxnId?: string;
    categoryId: string;
    description: string;
    amountLkr: number;
    paymentMethod: "Cash" | "Bank Transfer";
    includeInPnl?: boolean;
  }) => ActionResult;
  addStaffMember: (input: {
    clientTxnId?: string;
    name: string;
    roleTitle: string;
    payType: "Monthly" | "Daily";
    baseRateLkr: number;
  }) => ActionResult;
  recordPayroll: (input: {
    clientTxnId?: string;
    staffId: string;
    kind: PayrollRecord["kind"];
    grossAmountLkr: number;
    settleAdvance: boolean;
    advanceSettleAmountLkr?: number;
    note: string;
  }) => ActionResult;
  addCashAdjustment: (input: {
    clientTxnId?: string;
    type: "inflow" | "outflow";
    amountLkr: number;
    description: string;
  }) => ActionResult;
  updateHardwareSettings: (patch: Partial<HardwareSettings>) => ActionResult;
  isOffline: boolean;
  toggleSimulateOffline: () => ActionResult;
  syncNow: () => Promise<{
    syncedCount: number;
    skippedDuplicateCount: number;
    target: string;
  }>;
  restoreFromBackup: (rawJson: string) => ActionResult;
  runRecoveryTest: () => RecoveryTestResult;
  backupMeta: BackupEngineMeta;
  setAutoDailyBackup: (enabled: boolean) => void;
  runBackupNow: (options?: {
    trigger?: "auto-daily" | "manual";
    uploadToGoogleDrive?: boolean;
    interactiveDrive?: boolean;
    clientIdOverride?: string;
  }) => Promise<{
    ok: boolean;
    filename?: string;
    desktopSavedPath?: string;
    customFolderPath?: string | null;
    customFolderError?: string;
    driveUploaded?: boolean;
    driveError?: string;
    error?: string;
  }>;
  resetDemoData: () => ActionResult;
  updateAdminAccount: (input: {
    currentSecret: string;
    newUsername: string;
    newEmail?: string;
    newSecret?: string;
  }) => Promise<
    ActionResult<{
      userName: string;
      email?: string;
      emailConfirmationPending?: boolean;
    }>
  >;
}

const MillContext = createContext<MillContextValue | null>(null);

const VALID_ROLES = new Set<UserRole>(["Admin", "Manager", "Cashier", "Staff"]);

function parseSerializedMillState(raw: string): MillState {
  const rawParsed = JSON.parse(raw) as Partial<MillState>;
  const parsed = stripPrototypePollutionKeys(rawParsed);
  const validRole = VALID_ROLES.has(parsed.role as UserRole)
    ? (parsed.role as UserRole)
    : "Admin";
  const sessionCheck = isSessionValid(
    parsed.sessionExpiresAt,
    parsed.lastActivityAt
  );
  const rememberSession =
    Boolean(parsed.isAuthenticated) &&
    getRememberMePreference() &&
    typeof parsed.sessionExpiresAt === "number" &&
    Date.now() < parsed.sessionExpiresAt;
  const keepAuth = Boolean(
    parsed.isAuthenticated && (sessionCheck.valid || rememberSession)
  );
  const normalized = normalizeMillState(parsed);

  return {
    ...normalized,
    role: validRole,
    isAuthenticated: keepAuth,
    sessionExpiresAt: keepAuth ? parsed.sessionExpiresAt : undefined,
    lastActivityAt: keepAuth
      ? rememberSession && !sessionCheck.valid
        ? Date.now()
        : parsed.lastActivityAt
      : undefined,
    currentUserName: sanitizeText(
      normalized.currentUserName || INITIAL_MILL_STATE.currentUserName,
      60
    ),
  };
}

function loadInitialState(): MillState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_MILL_STATE;
    return parseSerializedMillState(raw);
  } catch (err) {
    captureError(err, "loadInitialState");
    return INITIAL_MILL_STATE;
  }
}

export function MillProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<MillState>(loadInitialState);
  const [browserOnline, setBrowserOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<string | null>(
    null
  );
  const [backupMeta, setBackupMeta] = useState<BackupEngineMeta>(() =>
    getBackupEngineMeta()
  );
  const postedTxnIdsRef = useRef<Set<string>>(new Set());
  const latestStateRef = useRef<MillState>(state);
  latestStateRef.current = state;
  const lastTouchRef = useRef<number>(0);

  const isOffline = !browserOnline || state.simulateOffline;

  useEffect(() => {
    const onOnline = () => setBrowserOnline(true);
    const onOffline = () => setBrowserOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const desktopHydratedRef = useRef<boolean>(false);

  // Hydrate durable desktop disk storage if localStorage is empty (e.g. fresh desktop update)
  useEffect(() => {
    const bridge = typeof window !== "undefined" ? window.ceylonDesktop : undefined;
    if (!bridge?.loadOfflineStore) {
      desktopHydratedRef.current = true;
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const hasLocal = Boolean(localStorage.getItem(STORAGE_KEY));
        if (!hasLocal) {
          const diskRaw = await bridge.loadOfflineStore();
          if (!cancelled && diskRaw) {
            const hydrated = parseSerializedMillState(diskRaw);
            setState(hydrated);
          }
        }
      } catch {
        // Keep current in-memory state if disk read fails
      } finally {
        if (!cancelled) {
          desktopHydratedRef.current = true;
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    try {
      const serialized = JSON.stringify(state);
      localStorage.setItem(STORAGE_KEY, serialized);
      saveAutoBackup(state);
      if (desktopHydratedRef.current && window.ceylonDesktop?.saveOfflineStore) {
        void window.ceylonDesktop.saveOfflineStore(serialized);
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [state]);

  // Enforce session max age & idle timeout automatically
  useEffect(() => {
    if (!state.isAuthenticated) return;
    const timer = window.setInterval(() => {
      const check = isSessionValid(state.sessionExpiresAt, state.lastActivityAt);
      if (!check.valid) {
        const reasonMsg =
          check.reason === "idle"
            ? "Session locked due to 15 minutes of inactivity. Please sign in again."
            : "Your 8-hour shift session has expired. Please sign in again.";
        setSessionExpiredNotice(reasonMsg);
        captureSecurityEvent("SESSION_EXPIRED", reasonMsg);
        setState((prev) => ({
          ...prev,
          isAuthenticated: false,
          sessionExpiresAt: undefined,
          lastActivityAt: undefined,
          auditLogs: [
            {
              id: uid("aud"),
              action: "SESSION_EXPIRED",
              detail: reasonMsg,
              user: prev.currentUserName,
              role: prev.role,
              timestamp: nowStamp(),
            },
            ...prev.auditLogs,
          ],
        }));
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [state.isAuthenticated, state.sessionExpiresAt, state.lastActivityAt]);

  const totalPackedOilL = 0;

  const totalOilStockL = useMemo(
    () => Number(state.bulkOilL.toFixed(2)),
    [state.bulkOilL]
  );

  const totalRawMaterialsKg = useMemo(
    () =>
      roundWeightKg(
        state.rawMaterials.reduce((sum, m) => sum + m.stockKg, 0)
      ),
    [state.rawMaterials]
  );

  const todayStats = useMemo(
    () => calculateTodayMetrics(state, todayDate()),
    [
      state.salesBills,
      state.rawMaterialSales,
      state.saleReturns,
      state.expenses,
      state.payrollRecords,
    ]
  );

  const todaySalesLkr = todayStats.todaySalesLkr;
  const todayBottlesSold = todayStats.todayBottlesSold;

  const cashBalanceLkr = useMemo(
    () => calculateCashBalance(state.cashEntries),
    [state.cashEntries]
  );

  const monthlyPnl = useMemo(
    () => calculateMonthlyPnl(state),
    [
      state.salesBills,
      state.rawMaterialSales,
      state.saleReturns,
      state.expenses,
      state.payrollRecords,
      state.pnlOpeningBaseline,
    ]
  );

  const clearSessionExpiredNotice = () => setSessionExpiredNotice(null);

  const touchActivity = () => {
    if (!state.isAuthenticated) return;
    const now = Date.now();
    if (now - lastTouchRef.current < 30_000) return;
    lastTouchRef.current = now;
    setState((prev) =>
      prev.isAuthenticated ? { ...prev, lastActivityAt: now } : prev
    );
  };

  const recordAuthFailure: MillContextValue["recordAuthFailure"] = (
    identifier,
    reason
  ) => {
    const cleanId = sanitizeText(identifier || "unknown", 60) || "unknown";
    const safeReason = redactSensitiveText(sanitizeText(reason, 140));
    captureSecurityEvent("AUTH_FAILED", `user=${cleanId} (${safeReason})`);
    setState((prev) => ({
      ...prev,
      auditLogs: [
        {
          id: uid("aud"),
          action: "AUTH_FAILED",
          detail: `Failed login attempt for "${cleanId}": ${safeReason}`,
          user: cleanId,
          role: prev.role,
          timestamp: nowStamp(),
        },
        ...prev.auditLogs,
      ],
    }));
  };

  const recordUnauthorizedAccess: MillContextValue["recordUnauthorizedAccess"] = (
    target,
    reason = "Insufficient role permissions"
  ) => {
    const safeTarget = sanitizeText(target, 60);
    const safeReason = redactSensitiveText(sanitizeText(reason, 120));
    captureSecurityEvent(
      "AUTHZ_DENIED",
      `role=${state.role} target=${safeTarget} (${safeReason})`
    );
    setState((prev) => ({
      ...prev,
      auditLogs: [
        {
          id: uid("aud"),
          action: "AUTHZ_DENIED",
          detail: `Blocked ${prev.role} (${prev.currentUserName}) access to ${safeTarget}: ${safeReason}`,
          user: prev.currentUserName,
          role: prev.role,
          timestamp: nowStamp(),
        },
        ...prev.auditLogs,
      ],
    }));
  };

  const ensureAuthorized = (action: PermissionAction): ActionResult<never> | null => {
    const check = authorizeMutation(state, action);
    if (check.ok) return null;

    if (check.expiredReason) {
      const msg = check.error ?? "Session expired. Please sign in again.";
      setSessionExpiredNotice(msg);
      captureSecurityEvent("SESSION_EXPIRED", msg);
      setState((prev) => ({
        ...prev,
        isAuthenticated: false,
        sessionExpiresAt: undefined,
        lastActivityAt: undefined,
      }));
      return { ok: false, error: msg };
    }

    const deniedMsg = check.error ?? "Unauthorized action.";
    recordUnauthorizedAccess(action, deniedMsg);
    return { ok: false, error: deniedMsg };
  };

  const login: MillContextValue["login"] = ({
    userName,
    role,
    authMode,
    sessionExpiresAt,
  }) => {
    const cleanName = sanitizeText(userName, 60) || "Staff User";
    const now = Date.now();
    lastTouchRef.current = now;
    setSessionExpiredNotice(null);
    captureSecurityEvent(
      "USER_LOGIN",
      `${cleanName} (${role}) via ${authMode} mode`
    );
    setState((prev) => ({
      ...prev,
      isAuthenticated: true,
      currentUserName: cleanName,
      role,
      authMode,
      sessionExpiresAt,
      lastActivityAt: now,
      auditLogs: [
        {
          id: uid("aud"),
          action: "USER_LOGIN",
          detail: `${cleanName} signed in as ${role} (${authMode === "supabase" ? "Supabase Auth" : "Demo Mode"}).`,
          user: cleanName,
          role,
          timestamp: nowStamp(),
        },
        ...prev.auditLogs,
      ],
    }));
  };

  const logout: MillContextValue["logout"] = (reason) => {
    clearSupabaseSession();
    const safeReason = reason ? sanitizeText(reason, 120) : undefined;
    if (safeReason) setSessionExpiredNotice(safeReason);
    captureSecurityEvent(
      "USER_LOGOUT",
      `${state.currentUserName} signed out${safeReason ? ` (${safeReason})` : ""}`
    );
    setState((prev) => ({
      ...prev,
      isAuthenticated: false,
      sessionExpiresAt: undefined,
      lastActivityAt: undefined,
      auditLogs: [
        {
          id: uid("aud"),
          action: "USER_LOGOUT",
          detail: `${prev.currentUserName} signed out${safeReason ? ` (${safeReason})` : ""}.`,
          user: prev.currentUserName,
          role: prev.role,
          timestamp: nowStamp(),
        },
        ...prev.auditLogs,
      ],
    }));
  };

  const buildContext = (): TransitionContext => ({
    user: latestStateRef.current.currentUserName,
    role: latestStateRef.current.role,
    timestamp: nowStamp(),
    todayDate: todayDate(),
    isOffline,
    uid,
  });

  const executeAtomicTransition = <T,>(
    permission: PermissionAction,
    clientTxnId: string | undefined,
    transitionFn: (prev: MillState, ctx: TransitionContext) => TransitionResult<T>
  ): ActionResult<T> => {
    const denied = ensureAuthorized(permission);
    if (denied) return denied;

    if (clientTxnId && postedTxnIdsRef.current.has(clientTxnId)) {
      return {
        ok: false,
        error: "Duplicate transaction prevented: this request was already processed.",
      };
    }

    const result = transitionFn(latestStateRef.current, buildContext());
    if (!result.ok) {
      return { ok: false, error: result.error };
    }

    if (clientTxnId) {
      const claim = claimClientTxnId(postedTxnIdsRef.current, clientTxnId);
      if (!claim.ok) return claim;
    }

    latestStateRef.current = result.nextState;
    setState(result.nextState);
    return { ok: true, data: result.data };
  };

  const completeSale: MillContextValue["completeSale"] = (input) =>
    executeAtomicTransition("pos:checkout", input.clientTxnId, (prev, ctx) =>
      applyCompleteSale(prev, input, ctx)
    );

  // Reprint never mutates stock or revenue
  const markReceiptReprint: MillContextValue["markReceiptReprint"] = (saleId) => {
    const denied = ensureAuthorized("pos:reprint");
    if (denied) return denied;
    const timestamp = nowStamp();
    setState((prev) => ({
      ...prev,
      salesBills: prev.salesBills.map((b) =>
        b.id === saleId ? { ...b, reprintCount: b.reprintCount + 1 } : b
      ),
      auditLogs: [
        {
          id: uid("aud"),
          action: "RECEIPT_REPRINT",
          txnId: sanitizeText(saleId, 40),
          txnType: "RECEIPT_REPRINT",
          detail: `Reprinted receipt for sale ID ${sanitizeText(saleId, 40)} (no stock/revenue change).`,
          user: prev.currentUserName,
          role: prev.role,
          timestamp,
        },
        ...prev.auditLogs,
      ],
    }));
    return { ok: true };
  };

  const processSaleReturn: MillContextValue["processSaleReturn"] = (input) =>
    executeAtomicTransition("pos:return", input.clientTxnId, (prev, ctx) =>
      applyProcessSaleReturn(prev, input, ctx)
    );

  const cancelSale: MillContextValue["cancelSale"] = (input) =>
    executeAtomicTransition("pos:void", input.clientTxnId, (prev, ctx) =>
      applyCancelSale(prev, input, ctx)
    );

  const confirmPurchase: MillContextValue["confirmPurchase"] = (input) =>
    executeAtomicTransition("purchase:create", input.clientTxnId, (prev, ctx) =>
      applyConfirmPurchase(prev, input, ctx)
    );

  const cancelPurchase: MillContextValue["cancelPurchase"] = (input) =>
    executeAtomicTransition("purchase:void", input.clientTxnId, (prev, ctx) =>
      applyCancelPurchase(prev, input, ctx)
    );

  const recordRawMaterialSale: MillContextValue["recordRawMaterialSale"] = (input) =>
    executeAtomicTransition("pos:checkout", input.clientTxnId, (prev, ctx) =>
      applyRecordRawMaterialSale(prev, input, ctx)
    );

  const cancelRawMaterialSale: MillContextValue["cancelRawMaterialSale"] = (input) =>
    executeAtomicTransition("pos:void", input.clientTxnId, (prev, ctx) =>
      applyCancelRawMaterialSale(prev, input, ctx)
    );

  const updatePurchaseRate: MillContextValue["updatePurchaseRate"] = (
    materialId,
    newRatePerKg,
    clientTxnId
  ) =>
    executeAtomicTransition("purchase:edit-rates", clientTxnId, (prev, ctx) =>
      applyUpdatePurchaseRate(prev, materialId, newRatePerKg, ctx)
    );

  const recordProductionBatch: MillContextValue["recordProductionBatch"] = (input) =>
    executeAtomicTransition("production:record", input.clientTxnId, (prev, ctx) =>
      applyProductionBatch(prev, input, ctx)
    );

  const recordBottlingTransfer: MillContextValue["recordBottlingTransfer"] = (input) =>
    executeAtomicTransition("bottling:record", input.clientTxnId, (prev, ctx) =>
      applyBottlingTransfer(prev, input, ctx)
    );

  const adjustOilStock: MillContextValue["adjustOilStock"] = (input) =>
    executeAtomicTransition("stock:adjust-oil", input.clientTxnId, (prev, ctx) =>
      applyOilStockAdjustment(prev, input, ctx)
    );

  const updateProductPrice: MillContextValue["updateProductPrice"] = (
    productId,
    newPriceLkr,
    clientTxnId
  ) =>
    executeAtomicTransition("products:manage", clientTxnId, (prev, ctx) =>
      applyUpdateProductPrice(prev, productId, newPriceLkr, ctx)
    );

  const createBottleProduct: MillContextValue["createBottleProduct"] = (input) =>
    executeAtomicTransition("products:manage", input.clientTxnId, (prev, ctx) =>
      applyCreateBottleProduct(prev, input, ctx)
    );

  const addSupplier: MillContextValue["addSupplier"] = (input) =>
    executeAtomicTransition("suppliers:manage", input.clientTxnId, (prev, ctx) =>
      applyAddSupplier(prev, input, ctx)
    );

  const settleSupplierPayable: MillContextValue["settleSupplierPayable"] = (input) =>
    executeAtomicTransition("suppliers:manage", input.clientTxnId, (prev, ctx) =>
      applySettleSupplierPayable(prev, input, ctx)
    );

  const addExpenseCategory: MillContextValue["addExpenseCategory"] = (
    name,
    includeInPnl,
    clientTxnId
  ) => {
    const denied = ensureAuthorized("expenses:manage");
    if (denied) return denied;

    const catCheck = validateRequiredText("Category name", name, 2, 50);
    if (!catCheck.ok) return { ok: false, error: catCheck.error };
    const clean = catCheck.value!;

    if (
      state.expenseCategories.some(
        (c) => c.name.toLowerCase() === clean.toLowerCase()
      )
    ) {
      return { ok: false, error: "Category already exists." };
    }

    const txnClaim = claimClientTxnId(postedTxnIdsRef.current, clientTxnId);
    if (!txnClaim.ok) return txnClaim;

    setState((prev) => ({
      ...prev,
      expenseCategories: [
        ...prev.expenseCategories,
        { id: uid("cat"), name: clean, includeInPnl },
      ],
    }));
    return { ok: true };
  };

  const addExpense: MillContextValue["addExpense"] = (input) =>
    executeAtomicTransition("expenses:manage", input.clientTxnId, (prev, ctx) =>
      applyAddExpense(prev, input, ctx)
    );

  const addStaffMember: MillContextValue["addStaffMember"] = ({
    clientTxnId,
    name,
    roleTitle,
    payType,
    baseRateLkr,
  }) => {
    const denied = ensureAuthorized("payroll:manage");
    if (denied) return denied;

    const nameCheck = validateRequiredText("Staff name", name, 2, 60);
    if (!nameCheck.ok) return { ok: false, error: nameCheck.error };
    const rateCheck = validatePositiveNumber("Base rate", baseRateLkr, 5_000_000);
    if (!rateCheck.ok) return { ok: false, error: rateCheck.error };

    const txnClaim = claimClientTxnId(postedTxnIdsRef.current, clientTxnId);
    if (!txnClaim.ok) return txnClaim;

    const cleanRoleTitle = sanitizeText(roleTitle, 50) || "Mill Worker";
    setState((prev) => ({
      ...prev,
      staff: [
        ...prev.staff,
        {
          id: uid("stf"),
          name: nameCheck.value!,
          roleTitle: cleanRoleTitle,
          payType,
          baseRateLkr: Math.round(rateCheck.value!),
          advanceBalanceLkr: 0,
        },
      ],
    }));
    return { ok: true };
  };

  const recordPayroll: MillContextValue["recordPayroll"] = (input) =>
    executeAtomicTransition("payroll:manage", input.clientTxnId, (prev, ctx) =>
      applyRecordPayroll(prev, input, ctx)
    );

  const addCashAdjustment: MillContextValue["addCashAdjustment"] = (input) =>
    executeAtomicTransition("cash:manage", input.clientTxnId, (prev, ctx) =>
      applyAddCashAdjustment(prev, input, ctx)
    );

  const sanitizeBillInput = (value: string, maxLen: number): string =>
    value.replace(/[\x00-\x1F\x7F<>]/g, "").slice(0, maxLen);

  const updateHardwareSettings: MillContextValue["updateHardwareSettings"] = (patch) => {
    const denied = ensureAuthorized("settings:manage");
    if (denied) return denied;
    const cleanPatch: Partial<HardwareSettings> = {
      ...patch,
    };
    const stringFields: Array<[keyof HardwareSettings, number]> = [
      ["shopName", 80],
      ["shopAddress", 140],
      ["shopPhone", 24],
      ["receiptHeaderTagline", 100],
      ["receiptHeaderExtra", 120],
      ["saleBillTitle", 50],
      ["purchaseBillTitle", 50],
      ["receiptFooterLine1", 120],
      ["receiptFooterLine2", 120],
      ["receiptFooterLine3", 120],
    ];
    for (const [field, maxLen] of stringFields) {
      const val = patch[field];
      if (typeof val === "string") {
        (cleanPatch as Record<string, unknown>)[field] = sanitizeBillInput(val, maxLen);
      }
    }
    if (
      patch.receiptHeaderAlign !== undefined &&
      patch.receiptHeaderAlign !== "center" &&
      patch.receiptHeaderAlign !== "left"
    ) {
      delete cleanPatch.receiptHeaderAlign;
    }
    if (
      patch.billFontSize !== undefined &&
      patch.billFontSize !== "compact" &&
      patch.billFontSize !== "standard" &&
      patch.billFontSize !== "large"
    ) {
      delete cleanPatch.billFontSize;
    }
    if (
      patch.billDividerStyle !== undefined &&
      patch.billDividerStyle !== "dashed" &&
      patch.billDividerStyle !== "solid" &&
      patch.billDividerStyle !== "none"
    ) {
      delete cleanPatch.billDividerStyle;
    }
    const nextHardware: HardwareSettings = {
      ...latestStateRef.current.hardware,
      ...cleanPatch,
    };
    setState((prev) => ({
      ...prev,
      hardware: { ...prev.hardware, ...cleanPatch },
    }));
    if (latestStateRef.current.authMode === "supabase") {
      void syncMillSettingsToSupabase(
        nextHardware,
        getSupabaseSession()?.accessToken
      );
    }
    return { ok: true };
  };

  const toggleSimulateOffline: MillContextValue["toggleSimulateOffline"] = () => {
    const denied = ensureAuthorized("settings:manage");
    if (denied) return denied;
    setState((prev) => ({
      ...prev,
      simulateOffline: !prev.simulateOffline,
    }));
    return { ok: true };
  };

  const syncNow: MillContextValue["syncNow"] = async () => {
    const denied = ensureAuthorized("settings:manage");
    if (denied) {
      return {
        syncedCount: 0,
        skippedDuplicateCount: 0,
        target: "Blocked (Admin permission required)",
      };
    }
    const result = await flushSyncOutbox(
      state.syncOutbox ?? [],
      isOffline,
      getSupabaseSession()?.accessToken
    );
    if (!isOffline) {
      const timestamp = nowStamp();
      setState((prev) => ({
        ...prev,
        syncOutbox: result.updatedQueue,
        auditLogs:
          result.syncedCount > 0
            ? [
                {
                  id: uid("aud"),
                  action: "SYNC_COMPLETED",
                  detail: `Synchronized ${result.syncedCount} queued offline transactions to ${result.target}.`,
                  user: prev.currentUserName,
                  role: prev.role,
                  timestamp,
                },
                ...prev.auditLogs,
              ]
            : prev.auditLogs,
      }));
    }
    return {
      syncedCount: result.syncedCount,
      skippedDuplicateCount: result.skippedDuplicateCount,
      target: result.target,
    };
  };

  const restoreFromBackup: MillContextValue["restoreFromBackup"] = (rawJson) => {
    const denied = ensureAuthorized("backup:manage");
    if (denied) return denied;

    const parsed = parseBackupFile(rawJson);
    if (!parsed.ok || !parsed.state) {
      return { ok: false, error: parsed.error ?? "Invalid backup file." };
    }
    const restoredState = parsed.state;
    const timestamp = nowStamp();
    void runRollingBackup(latestStateRef.current, "pre-restore");
    captureSecurityEvent("BACKUP_RESTORED", `${state.currentUserName} restored JSON backup.`);
    setState((prev) => ({
      ...normalizeMillState(restoredState),
      // Keep active verified session intact so restore cannot elevate privilege
      isAuthenticated: prev.isAuthenticated,
      currentUserName: prev.currentUserName,
      role: prev.role,
      authMode: prev.authMode,
      sessionExpiresAt: prev.sessionExpiresAt,
      lastActivityAt: Date.now(),
      lastBackupAt: timestamp,
      auditLogs: [
        {
          id: uid("aud"),
          action: "BACKUP_RESTORED",
          detail: "Database state restored from JSON backup file.",
          user: prev.currentUserName,
          role: prev.role,
          timestamp,
        },
        ...(restoredState.auditLogs ?? []),
      ],
    }));
    return { ok: true };
  };

  const setAutoDailyBackup = (enabled: boolean) => {
    const nextMeta = saveBackupEngineMeta({ autoDailyEnabled: enabled });
    setBackupMeta(nextMeta);
  };

  const runBackupNow: MillContextValue["runBackupNow"] = async (options) => {
    const denied = ensureAuthorized("backup:manage");
    if (denied) {
      return { ok: false, error: denied.error };
    }
    const trigger = options?.trigger ?? "manual";
    try {
      const localRes = await runRollingBackup(latestStateRef.current, trigger);
      let driveUploaded = false;
      let driveError: string | undefined;

      if (options?.uploadToGoogleDrive) {
        const driveRes = await uploadDailyBackupToGoogleDrive(
          latestStateRef.current,
          {
            interactiveIfNeeded: options.interactiveDrive ?? true,
            clientIdOverride: options.clientIdOverride,
          }
        );
        driveUploaded = driveRes.ok;
        driveError = driveRes.error;
      }

      const refreshedMeta = getBackupEngineMeta();
      setBackupMeta(refreshedMeta);
      setState((prev) => ({
        ...prev,
        lastBackupAt: localRes.entry.createdAt,
      }));

      return {
        ok: true,
        filename: localRes.filename,
        desktopSavedPath: localRes.desktopSavedPath,
        customFolderPath: localRes.customFolderPath,
        customFolderError: localRes.customFolderError,
        driveUploaded,
        driveError,
      };
    } catch (err) {
      captureError(err, "runBackupNow");
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Backup failed.",
      };
    }
  };

  // Automatic daily backup checkpoint scheduler (on authenticated launch + every 15 min)
  useEffect(() => {
    if (!state.isAuthenticated || !backupMeta.autoDailyEnabled) return;

    const checkAndRunDailyBackup = async () => {
      try {
        const currentMeta = getBackupEngineMeta();
        if (!currentMeta.autoDailyEnabled) return;
        const today = getTodayDateStr();
        const needsLocalDaily = currentMeta.lastDailyBackupDate !== today;
        const needsDriveDaily =
          !isOffline &&
          hasActiveGoogleDriveToken() &&
          currentMeta.lastDriveBackupDate !== today;

        if (!needsLocalDaily && !needsDriveDaily) return;

        if (needsLocalDaily) {
          const res = await runRollingBackup(latestStateRef.current, "auto-daily");
          setState((prev) => ({ ...prev, lastBackupAt: res.entry.createdAt }));
        }
        if (needsDriveDaily) {
          await uploadDailyBackupToGoogleDrive(latestStateRef.current, {
            interactiveIfNeeded: false,
          });
        }
        setBackupMeta(getBackupEngineMeta());
      } catch (err) {
        captureError(err, "dailyBackupScheduler");
      }
    };

    void checkAndRunDailyBackup();
    const timer = window.setInterval(() => {
      void checkAndRunDailyBackup();
    }, 15 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [state.isAuthenticated, backupMeta.autoDailyEnabled, isOffline]);

  const runRecoveryTest = () => {
    const denied = ensureAuthorized("backup:manage");
    if (denied) {
      return {
        passed: false,
        checkedAt: nowStamp(),
        checks: [{ label: "Authorization check", ok: false, detail: denied.error ?? "Denied" }],
      };
    }
    const result = runBackupRecoveryTest(state);
    const timestamp = nowStamp();
    setState((prev) => ({
      ...prev,
      lastBackupAt: result.checkedAt,
      auditLogs: [
        {
          id: uid("aud"),
          action: "RECOVERY_TEST",
          detail: `Automated backup & recovery test ${result.passed ? "PASSED" : "FAILED"} (${result.checks.length} checks).`,
          user: prev.currentUserName,
          role: prev.role,
          timestamp,
        },
        ...prev.auditLogs,
      ],
    }));
    return result;
  };

  const resetDemoData: MillContextValue["resetDemoData"] = () => {
    const denied = ensureAuthorized("backup:manage");
    if (denied) return denied;
    localStorage.removeItem(STORAGE_KEY);
    postedTxnIdsRef.current.clear();
    captureSecurityEvent("DEMO_RESET", `${state.currentUserName} reset local demo store.`);
    setState((prev) => ({
      ...INITIAL_MILL_STATE,
      isAuthenticated: prev.isAuthenticated,
      currentUserName: prev.currentUserName,
      role: prev.role,
      authMode: prev.authMode,
      sessionExpiresAt: prev.sessionExpiresAt,
      lastActivityAt: Date.now(),
    }));
    return { ok: true };
  };

  const updateAdminAccount: MillContextValue["updateAdminAccount"] = async ({
    currentSecret,
    newUsername,
    newEmail,
    newSecret,
  }) => {
    const denied = ensureAuthorized("settings:manage");
    if (denied) return denied;

    const result = await updateAdminCredentials({
      currentSecret,
      newUsername,
      newEmail,
      newSecret,
    });
    if (!result.ok || !result.userName) {
      return { ok: false, error: result.error ?? "Unable to update Admin credentials." };
    }

    const updatedName = result.userName;
    const timestamp = nowStamp();
    captureSecurityEvent(
      "ADMIN_CREDENTIALS_UPDATED",
      `Admin login details updated for "${updatedName}".`
    );

    setState((prev) => {
      const next: MillState = {
        ...prev,
        currentUserName: updatedName,
        auditLogs: [
          {
            id: uid("aud"),
            action: "ADMIN_CREDENTIALS_UPDATED",
            txnId: uid("adm"),
            txnType: "ADMIN_SECURITY",
            detail: `Updated Admin login details (now "${updatedName}").`,
            previousValues: { username: prev.currentUserName },
            updatedValues: { username: updatedName },
            user: updatedName,
            role: prev.role,
            timestamp,
          },
          ...prev.auditLogs,
        ],
      };
      latestStateRef.current = next;
      return next;
    });

    return {
      ok: true,
      data: {
        userName: updatedName,
        email: result.email,
        emailConfirmationPending: result.emailConfirmationPending,
      },
    };
  };

  return (
    <MillContext.Provider
      value={{
        state,
        totalPackedOilL,
        totalOilStockL,
        totalRawMaterialsKg,
        todaySalesLkr,
        todayBottlesSold,
        cashBalanceLkr,
        monthlyPnl,
        login,
        logout,
        sessionExpiredNotice,
        clearSessionExpiredNotice,
        recordAuthFailure,
        recordUnauthorizedAccess,
        touchActivity,
        completeSale,
        markReceiptReprint,
        processSaleReturn,
        cancelSale,
        confirmPurchase,
        cancelPurchase,
        recordRawMaterialSale,
        cancelRawMaterialSale,
        updatePurchaseRate,
        recordProductionBatch,
        recordBottlingTransfer,
        adjustOilStock,
        updateProductPrice,
        createBottleProduct,
        addSupplier,
        settleSupplierPayable,
        addExpenseCategory,
        addExpense,
        addStaffMember,
        recordPayroll,
        addCashAdjustment,
        updateHardwareSettings,
        isOffline,
        toggleSimulateOffline,
        syncNow,
        restoreFromBackup,
        runRecoveryTest,
        backupMeta,
        setAutoDailyBackup,
        runBackupNow,
        resetDemoData,
        updateAdminAccount,
      }}
    >
      {children}
    </MillContext.Provider>
  );
}

export function useMillStore(): MillContextValue {
  const ctx = useContext(MillContext);
  if (!ctx) throw new Error("useMillStore must be used inside MillProvider");
  return ctx;
}
