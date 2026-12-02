import {
  sanitizeText,
  stripPrototypePollutionKeys,
} from "@/lib/validation";
import type { MillState } from "@/types/system";

const AUTO_BACKUP_KEY = "ceylon_oil_mill_auto_backup_v1";
export const MAX_BACKUP_FILE_BYTES = 2 * 1024 * 1024; // 2 MB DoS limit

export interface BackupSnapshot {
  version: number;
  createdAt: string;
  state: MillState;
}

export interface RecoveryTestResult {
  passed: boolean;
  checkedAt: string;
  checks: Array<{ label: string; ok: boolean; detail: string }>;
}

export function saveAutoBackup(state: MillState): BackupSnapshot {
  const snapshot: BackupSnapshot = {
    version: 1,
    createdAt: new Date().toISOString().slice(0, 19).replace("T", " "),
    state,
  };
  try {
    localStorage.setItem(AUTO_BACKUP_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
  return snapshot;
}

export function getLastAutoBackup(): BackupSnapshot | null {
  try {
    const raw = localStorage.getItem(AUTO_BACKUP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BackupSnapshot;
    return stripPrototypePollutionKeys(parsed);
  } catch {
    return null;
  }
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

    return { ok: true, state: candidate as MillState };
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
