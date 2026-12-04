import { INITIAL_MILL_STATE } from "@/store/seedData";
import { createUniqueId } from "@/lib/utils";
import {
  sanitizeText,
  stripPrototypePollutionKeys,
} from "@/lib/validation";
import type { MillState } from "@/types/system";

const AUTO_BACKUP_KEY = "ceylon_oil_mill_auto_backup_v1";
const BACKUP_HISTORY_KEY = "ceylon_oil_mill_backup_history_v1";
const BACKUP_ENGINE_META_KEY = "ceylon_oil_mill_backup_meta_v1";
const MAX_HISTORY_ENTRIES = 7;

export const MAX_BACKUP_FILE_BYTES = 2 * 1024 * 1024; // 2 MB DoS limit

export interface BackupSnapshot {
  version: number;
  createdAt: string;
  state: MillState;
}

export interface BackupHistoryEntry {
  id: string;
  backupDate: string;
  createdAt: string;
  trigger: "auto-daily" | "manual" | "pre-restore";
  billsCount: number;
  bulkOilL: number;
  checksum: string;
  rawStateJson: string;
}

export interface BackupEngineMeta {
  autoDailyEnabled: boolean;
  lastDailyBackupDate?: string;
  lastBackupAt?: string;
  lastBackupStatus?: string;
  lastDriveBackupDate?: string;
  lastDriveBackupAt?: string;
  lastDriveFileName?: string;
  lastDriveError?: string;
  googleClientId?: string;
}

export interface RecoveryTestResult {
  passed: boolean;
  checkedAt: string;
  checks: Array<{ label: string; ok: boolean; detail: string }>;
}

function nowIsoStamp(): string {
  return new Date().toISOString().slice(0, 19).replace("T", " ");
}

export function getTodayDateStr(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function computeFastChecksum(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function safeWriteLocalStorage(key: string, value: string): boolean {
  try {
    if (typeof localStorage === "undefined") return false;
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function getBackupEngineMeta(): BackupEngineMeta {
  try {
    if (typeof localStorage === "undefined") {
      return { autoDailyEnabled: true };
    }
    const raw = localStorage.getItem(BACKUP_ENGINE_META_KEY);
    if (!raw) return { autoDailyEnabled: true };
    const parsed = stripPrototypePollutionKeys(
      JSON.parse(raw) as Partial<BackupEngineMeta>
    );
    return {
      autoDailyEnabled:
        typeof parsed.autoDailyEnabled === "boolean"
          ? parsed.autoDailyEnabled
          : true,
      lastDailyBackupDate: parsed.lastDailyBackupDate,
      lastBackupAt: parsed.lastBackupAt,
      lastBackupStatus: parsed.lastBackupStatus,
      lastDriveBackupDate: parsed.lastDriveBackupDate,
      lastDriveBackupAt: parsed.lastDriveBackupAt,
      lastDriveFileName: parsed.lastDriveFileName,
      lastDriveError: parsed.lastDriveError,
      googleClientId:
        typeof parsed.googleClientId === "string"
          ? sanitizeText(parsed.googleClientId, 160)
          : undefined,
    };
  } catch {
    return { autoDailyEnabled: true };
  }
}

export function saveBackupEngineMeta(
  patch: Partial<BackupEngineMeta>
): BackupEngineMeta {
  const next: BackupEngineMeta = {
    ...getBackupEngineMeta(),
    ...patch,
  };
  safeWriteLocalStorage(BACKUP_ENGINE_META_KEY, JSON.stringify(next));
  return next;
}

/**
 * Normalizes any parsed/restored MillState object so missing or null arrays/numbers
 * can never cause runtime property-access crashes across screens.
 */
export function normalizeMillState(candidate: Partial<MillState>): MillState {
  const numOr = (val: unknown, fallback: number, min = 0) =>
    typeof val === "number" && Number.isFinite(val) && val >= min ? val : fallback;

  const arrOr = <T,>(val: unknown, fallback: T[]): T[] =>
    Array.isArray(val) ? (val as T[]) : fallback;

  const rawHw =
    candidate.hardware && typeof candidate.hardware === "object"
      ? candidate.hardware
      : {};

  return {
    ...INITIAL_MILL_STATE,
    ...candidate,
    isAuthenticated: Boolean(candidate.isAuthenticated),
    currentUserName: sanitizeText(
      typeof candidate.currentUserName === "string"
        ? candidate.currentUserName
        : INITIAL_MILL_STATE.currentUserName,
      60
    ),
    bulkOilL: numOr(candidate.bulkOilL, INITIAL_MILL_STATE.bulkOilL, 0),
    bulkOilCostPerLiterLkr: numOr(
      candidate.bulkOilCostPerLiterLkr,
      INITIAL_MILL_STATE.bulkOilCostPerLiterLkr,
      0
    ),
    rawMaterials: arrOr(candidate.rawMaterials, INITIAL_MILL_STATE.rawMaterials),
    purchaseRateHistory: arrOr(
      candidate.purchaseRateHistory,
      INITIAL_MILL_STATE.purchaseRateHistory
    ),
    products: arrOr(candidate.products, INITIAL_MILL_STATE.products),
    priceHistory: arrOr(candidate.priceHistory, INITIAL_MILL_STATE.priceHistory),
    suppliers: arrOr(candidate.suppliers, INITIAL_MILL_STATE.suppliers),
    purchaseBills: arrOr(candidate.purchaseBills, INITIAL_MILL_STATE.purchaseBills),
    rawMaterialSales: arrOr(
      candidate.rawMaterialSales,
      INITIAL_MILL_STATE.rawMaterialSales
    ),
    productionBatches: arrOr(
      candidate.productionBatches,
      INITIAL_MILL_STATE.productionBatches
    ),
    bottlingRecords: arrOr(
      candidate.bottlingRecords,
      INITIAL_MILL_STATE.bottlingRecords
    ),
    stockLedger: arrOr(candidate.stockLedger, INITIAL_MILL_STATE.stockLedger),
    salesBills: arrOr(candidate.salesBills, INITIAL_MILL_STATE.salesBills),
    saleReturns: arrOr(candidate.saleReturns, INITIAL_MILL_STATE.saleReturns),
    expenseCategories: arrOr(
      candidate.expenseCategories,
      INITIAL_MILL_STATE.expenseCategories
    ),
    expenses: arrOr(candidate.expenses, INITIAL_MILL_STATE.expenses),
    staff: arrOr(candidate.staff, INITIAL_MILL_STATE.staff),
    payrollRecords: arrOr(
      candidate.payrollRecords,
      INITIAL_MILL_STATE.payrollRecords
    ),
    cashEntries: arrOr(candidate.cashEntries, INITIAL_MILL_STATE.cashEntries),
    auditLogs: arrOr(candidate.auditLogs, INITIAL_MILL_STATE.auditLogs),
    weeklySalesBaseline: arrOr(
      candidate.weeklySalesBaseline,
      INITIAL_MILL_STATE.weeklySalesBaseline
    ),
    syncOutbox: arrOr(candidate.syncOutbox, INITIAL_MILL_STATE.syncOutbox),
    simulateOffline: Boolean(candidate.simulateOffline),
    nextSaleSeq: numOr(candidate.nextSaleSeq, INITIAL_MILL_STATE.nextSaleSeq, 1),
    nextPurchaseSeq: numOr(
      candidate.nextPurchaseSeq,
      INITIAL_MILL_STATE.nextPurchaseSeq,
      1
    ),
    nextRawSaleSeq: numOr(
      candidate.nextRawSaleSeq,
      INITIAL_MILL_STATE.nextRawSaleSeq,
      1
    ),
    nextBatchSeq: numOr(
      candidate.nextBatchSeq,
      INITIAL_MILL_STATE.nextBatchSeq,
      1
    ),
    hardware: {
      ...INITIAL_MILL_STATE.hardware,
      ...rawHw,
    },
  };
}

export function saveAutoBackup(state: MillState): BackupSnapshot {
  const snapshot: BackupSnapshot = {
    version: 1,
    createdAt: nowIsoStamp(),
    state,
  };
  safeWriteLocalStorage(AUTO_BACKUP_KEY, JSON.stringify(snapshot));
  return snapshot;
}

export function getLastAutoBackup(): BackupSnapshot | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(AUTO_BACKUP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BackupSnapshot;
    return stripPrototypePollutionKeys(parsed);
  } catch {
    return null;
  }
}

export function listBackupHistory(): BackupHistoryEntry[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(BACKUP_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => stripPrototypePollutionKeys(item as BackupHistoryEntry))
      .filter(
        (item) =>
          item &&
          typeof item.id === "string" &&
          typeof item.rawStateJson === "string"
      );
  } catch {
    return [];
  }
}

function saveBackupHistoryList(entries: BackupHistoryEntry[]): void {
  const queue = entries.slice(0, MAX_HISTORY_ENTRIES);
  while (queue.length > 0) {
    if (safeWriteLocalStorage(BACKUP_HISTORY_KEY, JSON.stringify(queue))) {
      return;
    }
    // Evict oldest snapshot if localStorage hits quota limit
    queue.pop();
  }
}

/**
 * Creates a rolling verified backup snapshot in localStorage AND (when in Electron desktop)
 * persists a dated JSON file into userData/pos-data/backups plus any linked Google Drive sync folder.
 */
export async function runRollingBackup(
  state: MillState,
  trigger: BackupHistoryEntry["trigger"] = "manual"
): Promise<{
  ok: boolean;
  filename: string;
  entry: BackupHistoryEntry;
  desktopSavedPath?: string;
  customFolderPath?: string | null;
  customFolderError?: string;
}> {
  saveAutoBackup(state);
  const backupDate = getTodayDateStr();
  const createdAt = nowIsoStamp();
  const rawStateJson = JSON.stringify(state);
  const checksum = computeFastChecksum(rawStateJson);
  const filename = `ceylon-oil-mill-backup-${backupDate}.json`;

  const entry: BackupHistoryEntry = {
    id: createUniqueId("bak"),
    backupDate,
    createdAt,
    trigger,
    billsCount: state.salesBills.length + state.purchaseBills.length,
    bulkOilL: Number(state.bulkOilL.toFixed(2)),
    checksum,
    rawStateJson,
  };

  const current = listBackupHistory();
  const filtered =
    trigger === "auto-daily"
      ? current.filter(
          (item) =>
            !(item.trigger === "auto-daily" && item.backupDate === backupDate)
        )
      : current;
  saveBackupHistoryList([entry, ...filtered]);

  let desktopSavedPath: string | undefined;
  let customFolderPath: string | null | undefined;
  let customFolderError: string | undefined;

  const bridge = typeof window !== "undefined" ? window.ceylonDesktop : undefined;
  if (bridge?.writeBackupSnapshot) {
    const res = await bridge.writeBackupSnapshot(
      filename,
      JSON.stringify(
        {
          version: 2,
          createdAt,
          checksum,
          state,
        },
        null,
        2
      )
    );
    if (res.ok) {
      desktopSavedPath = res.primaryPath;
      customFolderPath = res.customFolderPath ?? null;
      customFolderError = res.customFolderError;
    } else {
      customFolderError = res.error;
    }
  }

  saveBackupEngineMeta({
    lastDailyBackupDate:
      trigger === "auto-daily" || trigger === "manual"
        ? backupDate
        : getBackupEngineMeta().lastDailyBackupDate,
    lastBackupAt: createdAt,
    lastBackupStatus: customFolderPath
      ? `Saved locally + Sync folder (${filename})`
      : desktopSavedPath
        ? `Saved to disk (${filename})`
        : `Rolling snapshot saved (${filename})`,
  });

  return {
    ok: true,
    filename,
    entry,
    desktopSavedPath,
    customFolderPath,
    customFolderError,
  };
}

export function parseBackupFile(rawText: string): {
  ok: boolean;
  state?: MillState;
  error?: string;
} {
  if (rawText.length > MAX_BACKUP_FILE_BYTES) {
    return {
      ok: false,
      error: "Backup file exceeds 2 MB safety limit.",
    };
  }
  try {
    const rawParsed = JSON.parse(rawText) as Partial<MillState> & {
      state?: Partial<MillState>;
    };
    const safeParsed = stripPrototypePollutionKeys(rawParsed);
    const candidate = safeParsed.state ?? safeParsed;

    if (
      !candidate ||
      typeof candidate !== "object" ||
      !Array.isArray(candidate.products) ||
      !Array.isArray(candidate.rawMaterials) ||
      !Array.isArray(candidate.salesBills) ||
      !Array.isArray(candidate.purchaseBills)
    ) {
      return {
        ok: false,
        error: "Invalid backup JSON: missing required Ceylon Oil Mill tables.",
      };
    }

    if (
      typeof candidate.bulkOilL !== "number" ||
      !Number.isFinite(candidate.bulkOilL) ||
      candidate.bulkOilL < 0
    ) {
      return {
        ok: false,
        error: "Invalid backup data: bulkOilL must be a non-negative number.",
      };
    }

    for (const prod of candidate.products) {
      if (
        !prod ||
        typeof prod.id !== "string" ||
        typeof prod.barcode !== "string" ||
        typeof prod.stockBottles !== "number" ||
        !Number.isFinite(prod.stockBottles) ||
        prod.stockBottles < 0 ||
        typeof prod.priceLkr !== "number" ||
        !Number.isFinite(prod.priceLkr) ||
        prod.priceLkr <= 0
      ) {
        return {
          ok: false,
          error: "Invalid product record found in backup file.",
        };
      }
      prod.sizeLabel = sanitizeText(prod.sizeLabel, 32);
      prod.barcode = sanitizeText(prod.barcode, 32);
    }

    for (const mat of candidate.rawMaterials) {
      if (
        !mat ||
        typeof mat.stockKg !== "number" ||
        !Number.isFinite(mat.stockKg) ||
        mat.stockKg < 0 ||
        typeof mat.currentRatePerKg !== "number" ||
        !Number.isFinite(mat.currentRatePerKg) ||
        mat.currentRatePerKg <= 0
      ) {
        return {
          ok: false,
          error: "Invalid raw material record found in backup file.",
        };
      }
      mat.name = sanitizeText(mat.name, 60);
    }

    return { ok: true, state: normalizeMillState(candidate) };
  } catch {
    return { ok: false, error: "Could not parse backup JSON file." };
  }
}

export function runBackupRecoveryTest(state: MillState): RecoveryTestResult {
  const snapshot = saveAutoBackup(state);
  const restored = getLastAutoBackup();

  const roundTripOk =
    Boolean(restored) &&
    restored?.state.products.length === snapshot.state.products.length &&
    restored?.state.salesBills.length === snapshot.state.salesBills.length;

  const noNegativeOil =
    (restored?.state.bulkOilL ?? -1) >= 0 &&
    (restored?.state.products ?? []).every((p) => p.stockBottles >= 0);

  const noNegativeRaw = (restored?.state.rawMaterials ?? []).every(
    (m) => m.stockKg >= 0
  );

  const barcodes = (restored?.state.products ?? []).map((p) => p.barcode);
  const uniqueBarcodes = new Set(barcodes).size === barcodes.length;

  const billNumbers = (restored?.state.salesBills ?? []).map(
    (b) => b.billNumber
  );
  const uniqueBills = new Set(billNumbers).size === billNumbers.length;

  const checks = [
    {
      label: "Snapshot serialization & restore round-trip",
      ok: roundTripOk,
      detail: roundTripOk
        ? `${snapshot.state.products.length} SKUs, ${snapshot.state.salesBills.length} sales bills verified`
        : "Snapshot restore mismatch",
    },
    {
      label: "No negative oil / bottle stock invariant",
      ok: noNegativeOil,
      detail: noNegativeOil
        ? `Bulk ${snapshot.state.bulkOilL} L, all SKUs >= 0`
        : "Negative oil stock detected",
    },
    {
      label: "No negative raw material stock",
      ok: noNegativeRaw,
      detail: noNegativeRaw
        ? `${snapshot.state.rawMaterials.length} raw materials >= 0 kg`
        : "Negative raw material detected",
    },
    {
      label: "Unique Code 128 barcodes & bill numbers",
      ok: uniqueBarcodes && uniqueBills,
      detail:
        uniqueBarcodes && uniqueBills
          ? "Zero duplicate barcodes or bill IDs"
          : "Duplicate key detected",
    },
  ];

  return {
    passed: checks.every((c) => c.ok),
    checkedAt: snapshot.createdAt,
    checks,
  };
}
