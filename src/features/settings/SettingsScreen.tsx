import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  CheckCircle2,
  Cloud,
  CloudOff,
  DatabaseBackup,
  Download,
  FileText,
  FolderSync,
  HardDriveUpload,
  KeyRound,
  Printer,
  RefreshCw,
  RotateCcw,
  ScanBarcode,
  Server,
  ShieldCheck,
  Tag,
  Upload,
} from "lucide-react";
import { Code128Barcode } from "@/components/pos/Code128Barcode";
import { ReceiptSheet } from "@/components/pos/ReceiptSheet";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { ReceiptModal, type ReceiptTarget } from "@/features/pos/ReceiptModal";
import { INITIAL_MILL_STATE } from "@/store/seedData";
import type {
  BillDividerStyle,
  BillFontSize,
  BillTextAlign,
} from "@/types/system";
import {
  listBackupHistory,
  MAX_BACKUP_FILE_BYTES,
  type BackupHistoryEntry,
  type RecoveryTestResult,
} from "@/lib/backupRecovery";
import { getActiveAdminEmail } from "@/lib/authService";
import { triggerIsolatedPrint } from "@/lib/escpos";
import { getGoogleDriveClientId } from "@/lib/googleDriveBackup";
import { getMonitoringConfig } from "@/lib/monitoring";
import { getSupabaseConfig } from "@/lib/syncEngine";
import { cn, formatLKR } from "@/lib/utils";
import { useMillStore } from "@/store/millStore";

const STACK_ROWS = [
  { component: "Frontend", technology: "React + TypeScript", status: "Active" },
  { component: "UI", technology: "Tailwind CSS + shadcn/ui", status: "Active" },
  { component: "Desktop application", technology: "Electron (electron/main.ts)", status: "Configured" },
  { component: "Backend", technology: "Supabase", status: "Ready" },
  { component: "Database", technology: "PostgreSQL (001_initial_schema.sql)", status: "Schema Ready" },
  { component: "Authentication", technology: "Admin-Only Auth (Salted SHA-256 / Supabase Ready)", status: "Active" },
  { component: "Real-time updates", technology: "Supabase Realtime + Sync Outbox", status: "Active" },
  { component: "Offline local database", technology: "SQLite (sqliteSchema.sql) + Local Cache", status: "Active" },
  { component: "Receipt printing", technology: "ESC/POS integration (80 mm / 58 mm)", status: "Active" },
  { component: "Barcode generation", technology: "Code 128", status: "Active" },
  { component: "Reports", technology: "PDF / Excel (CSV BOM) export", status: "Active" },
  { component: "Monitoring", technology: "Sentry + ErrorBoundary", status: "Active" },
  { component: "Backup", technology: "Automated database backups & recovery tests", status: "Active" },
];

export function SettingsScreen() {
  const {
    state,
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
  } = useMillStore();
  const isDesktop =
    typeof window !== "undefined" && Boolean(window.ceylonDesktop?.isDesktop);
  const [savedNotice, setSavedNotice] = useState("");
  const [adminUsername, setAdminUsername] = useState(state.currentUserName);
  const [adminEmail, setAdminEmail] = useState(() => getActiveAdminEmail());
  const [currentSecret, setCurrentSecret] = useState("");
  const [newSecret, setNewSecret] = useState("");
  const [confirmSecret, setConfirmSecret] = useState("");
  const [credError, setCredError] = useState("");
  const [credSuccess, setCredSuccess] = useState("");
  const [credSubmitting, setCredSubmitting] = useState(false);
  const [scannerTestInput, setScannerTestInput] = useState("");
  const [scannerTestResult, setScannerTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [testReceipt, setTestReceipt] = useState<ReceiptTarget | null>(null);
  const [billPreviewKind, setBillPreviewKind] = useState<"sale" | "purchase">("purchase");
  const [billFormatSaved, setBillFormatSaved] = useState("");
  const [testLabelOpen, setTestLabelOpen] = useState(false);
  const [syncNotice, setSyncNotice] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [recoveryResult, setRecoveryResult] = useState<RecoveryTestResult | null>(
    null
  );
  const [backupHistory, setBackupHistory] = useState<BackupHistoryEntry[]>(() =>
    listBackupHistory()
  );
  const [desktopBackupDir, setDesktopBackupDir] = useState<string>("");
  const [customBackupDir, setCustomBackupDir] = useState<string | null>(null);
  const [driveClientId, setDriveClientId] = useState<string>(() =>
    getGoogleDriveClientId()
  );
  const [backupStatusMsg, setBackupStatusMsg] = useState("");
  const [backupBusy, setBackupBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const bridge = window.ceylonDesktop;
    if (!bridge?.getBackupStatus) return;
    void bridge.getBackupStatus().then((info) => {
      setDesktopBackupDir(info.defaultBackupDir);
      setCustomBackupDir(info.customBackupDir);
    });
  }, []);

  const supaConfig = getSupabaseConfig();
  const monConfig = getMonitoringConfig();
  const pendingOutbox = (state.syncOutbox ?? []).filter(
    (item) => item.status === "pending"
  );

  const handleSync = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const res = await syncNow();
      setSyncNotice(
        isOffline
          ? "Offline mode active — transactions stay queued safely in local outbox."
          : `Synchronized ${res.syncedCount} transactions to ${res.target} (${res.skippedDuplicateCount} duplicates prevented).`
      );
    } finally {
      setSyncing(false);
    }
  };

  const handleRestoreFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".json")) {
      setBackupStatusMsg("Only .json backup files are permitted.");
      e.target.value = "";
      return;
    }
    if (file.size > MAX_BACKUP_FILE_BYTES) {
      setBackupStatusMsg("Backup file exceeds the 2 MB safety limit.");
      e.target.value = "";
      return;
    }
    try {
      const text = await file.text();
      const res = restoreFromBackup(text);
      setBackupHistory(listBackupHistory());
      setBackupStatusMsg(
        res.ok
          ? "Database state restored from JSON backup."
          : res.error ?? "Backup restore failed."
      );
    } catch {
      setBackupStatusMsg("Could not read the selected backup file.");
    }
    e.target.value = "";
  };

  const handleRunManualBackup = async (uploadToDrive: boolean) => {
    if (backupBusy) return;
    setBackupBusy(true);
    setBackupStatusMsg("");
    try {
      const res = await runBackupNow({
        trigger: "manual",
        uploadToGoogleDrive: uploadToDrive,
        interactiveDrive: uploadToDrive,
        clientIdOverride: driveClientId,
      });
      setBackupHistory(listBackupHistory());
      if (!res.ok) {
        setBackupStatusMsg(res.error ?? "Backup failed.");
        return;
      }
      if (uploadToDrive) {
        setBackupStatusMsg(
          res.driveUploaded
            ? `Saved locally & uploaded "${res.filename}" to Google Drive.`
            : `Local backup saved (${res.filename}). Drive note: ${res.driveError ?? "not uploaded"}`
        );
      } else if (res.customFolderPath) {
        setBackupStatusMsg(`Backup saved locally & synced to: ${res.customFolderPath}`);
      } else {
        setBackupStatusMsg(
          `Verified backup "${res.filename}" saved (${res.desktopSavedPath ?? "browser storage"}).`
        );
      }
    } finally {
      setBackupBusy(false);
    }
  };

  const handlePickDriveFolder = async () => {
    const bridge = window.ceylonDesktop;
    if (!bridge?.pickBackupFolder) return;
    const picked = await bridge.pickBackupFolder();
    if (!picked.canceled && picked.folderPath) {
      setCustomBackupDir(picked.folderPath);
      setBackupStatusMsg(`Linked backup sync folder: ${picked.folderPath}`);
      await handleRunManualBackup(false);
    } else if (picked.error) {
      setBackupStatusMsg(picked.error);
    }
  };

  const handleClearDriveFolder = async () => {
    const bridge = window.ceylonDesktop;
    if (!bridge?.clearBackupFolder) return;
    await bridge.clearBackupFolder();
    setCustomBackupDir(null);
    setBackupStatusMsg("Unlinked custom Google Drive sync folder.");
  };

  const handleSave = () => {
    setSavedNotice("Hardware and shop profile settings saved.");
    setTimeout(() => setSavedNotice(""), 3000);
  };

  const handleSaveBillFormat = () => {
    updateHardwareSettings({
      shopName: state.hardware.shopName.trim() || "Ceylon Oil Mill",
      shopAddress: state.hardware.shopAddress.trim(),
      shopPhone: state.hardware.shopPhone.trim(),
      receiptHeaderTagline: (state.hardware.receiptHeaderTagline ?? "").trim(),
      receiptHeaderExtra: (state.hardware.receiptHeaderExtra ?? "").trim(),
      saleBillTitle: (state.hardware.saleBillTitle ?? "").trim(),
      purchaseBillTitle: (state.hardware.purchaseBillTitle ?? "").trim(),
      receiptFooterLine1: (state.hardware.receiptFooterLine1 ?? "").trim(),
      receiptFooterLine2: (state.hardware.receiptFooterLine2 ?? "").trim(),
      receiptFooterLine3: (state.hardware.receiptFooterLine3 ?? "").trim(),
    });
    setBillFormatSaved("Bill header, layout, and footer format saved.");
    setTimeout(() => setBillFormatSaved(""), 3500);
  };

  const handleResetBillFormat = () => {
    const def = INITIAL_MILL_STATE.hardware;
    updateHardwareSettings({
      receiptHeaderTagline: def.receiptHeaderTagline,
      receiptHeaderExtra: def.receiptHeaderExtra,
      receiptHeaderAlign: def.receiptHeaderAlign,
      saleBillTitle: def.saleBillTitle,
      purchaseBillTitle: def.purchaseBillTitle,
      showBillTitle: def.showBillTitle,
      showHeaderContact: def.showHeaderContact,
      showDateTime: def.showDateTime,
      showPartyDetails: def.showPartyDetails,
      showCashierOrRef: def.showCashierOrRef,
      showWeightBreakdown: def.showWeightBreakdown,
      showBarcode: def.showBarcode,
      showSignatureLine: def.showSignatureLine,
      billFontSize: def.billFontSize,
      billDividerStyle: def.billDividerStyle,
      receiptFooterLine1: def.receiptFooterLine1,
      receiptFooterLine2: def.receiptFooterLine2,
      receiptFooterLine3: def.receiptFooterLine3,
    });
    setBillFormatSaved("Bill format reset to default template.");
    setTimeout(() => setBillFormatSaved(""), 3500);
  };

  const handleUpdateCredentials = async (e: FormEvent) => {
    e.preventDefault();
    if (credSubmitting) return;
    setCredError("");
    setCredSuccess("");

    if (newSecret !== confirmSecret) {
      setCredError("New password / PIN and confirmation do not match.");
      return;
    }

    setCredSubmitting(true);
    try {
      const res = await updateAdminAccount({
        currentSecret,
        newUsername: adminUsername,
        newEmail: state.authMode === "supabase" ? adminEmail : undefined,
        newSecret: newSecret.trim() ? newSecret : undefined,
      });
      if (!res.ok || !res.data) {
        setCredError(res.error ?? "Failed to update Admin credentials.");
        return;
      }
      setAdminUsername(res.data.userName);
      if (res.data.email) {
        setAdminEmail(res.data.email);
      }
      setCurrentSecret("");
      setNewSecret("");
      setConfirmSecret("");
      setCredSuccess(
        res.data.emailConfirmationPending
          ? `Details updated for "${res.data.userName}". Check your new email inbox to confirm the email change.`
          : `Admin login details updated for "${res.data.userName}".`
      );
    } finally {
      setCredSubmitting(false);
    }
  };

  const handleScannerTest = (e: FormEvent) => {
    e.preventDefault();
    const query = scannerTestInput.trim().toLowerCase();
    if (!query) return;
    const match = state.products.find(
      (p) => p.barcode.toLowerCase() === query
    );
    if (match) {
      setScannerTestResult({
        ok: true,
        message: `Detected ${match.sizeLabel} (${match.barcode}) · ${formatLKR(match.priceLkr)} — ready for Sales POS.`,
      });
    } else {
      setScannerTestResult({
        ok: false,
        message: `Unknown barcode "${scannerTestInput.trim()}". Try 200000000025 or 200000000100.`,
      });
    }
    setScannerTestInput("");
  };

  const handleDownloadBackup = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ceylon-oil-mill-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const sampleSale = state.salesBills[0];
  const samplePurchase = state.purchaseBills[0];
  const sampleProduct = state.products[1] ?? state.products[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-ink leading-tight">
            Settings &amp; hardware
          </h1>
          <p className="text-xs sm:text-sm text-ink-secondary mt-1">
            Configure USB barcode scanner, 80 mm thermal POS printer, optional barcode label printer, permissions, and backups.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
          <Button variant="outline" size="md" onClick={handleDownloadBackup}>
            <Download className="w-4 h-4" />
            <span>Export JSON backup</span>
          </Button>
          <Button variant="outline" size="md" onClick={resetDemoData}>
            <RotateCcw className="w-4 h-4" />
            <span>Reset demo data</span>
          </Button>
        </div>
      </div>

      {savedNotice && (
        <div className="rounded-lg bg-primary-soft border border-primary-border px-4 py-2.5 text-xs font-medium text-forest-900">
          {savedNotice}
        </div>
      )}

      {/* 09 · Hardware Integration Schematics & Live Tests (matching Figure 07) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* 1. USB Barcode Scanner */}
        <Card className="p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3 text-center">
            <div className="flex justify-end">
              <Badge variant="primary">
                {state.hardware.scannerMode === "USB Keyboard Wedge (Enter)"
                  ? "Keyboard input"
                  : "Manual"}
              </Badge>
            </div>
            {/* Scanner Schematic SVG */}
            <svg viewBox="0 0 120 76" className="w-24 h-16 mx-auto" aria-hidden="true">
              <rect x="24" y="6" width="72" height="28" rx="9" fill="#2A4236" />
              <rect x="30" y="13" width="22" height="14" rx="4" fill="#9BB4A7" />
              <rect x="49" y="28" width="22" height="34" rx="7" fill="#2A4236" />
              <line x1="60" y1="62" x2="60" y2="74" stroke="#9BB4A7" strokeWidth="2.5" />
            </svg>
            <div>
              <div className="text-sm font-bold text-forest-900">
                USB barcode scanner
              </div>
              <p className="text-xs text-ink-muted mt-1">
                Scan කර automatically product එක bill එකට add කරයි.
              </p>
            </div>
          </div>

          <form onSubmit={handleScannerTest} className="space-y-2 pt-2 border-t border-border">
            <div className="flex gap-1.5">
              <input
                type="text"
                value={scannerTestInput}
                onChange={(e) => setScannerTestInput(e.target.value)}
                placeholder="Test scan (e.g. 200000000025)"
                className="flex-1 h-8 px-2.5 rounded-lg border border-border bg-surface-muted text-xs text-ink focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
              <Button type="submit" variant="secondary" size="sm">
                <ScanBarcode className="w-3.5 h-3.5" />
                <span>Test</span>
              </Button>
            </div>
            {scannerTestResult && (
              <p
                className={`text-[11px] flex items-start gap-1 ${
                  scannerTestResult.ok ? "text-primary" : "text-gold"
                }`}
              >
                {scannerTestResult.ok && (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                )}
                <span>{scannerTestResult.message}</span>
              </p>
            )}
          </form>
        </Card>

        {/* 2. 80 mm Thermal POS Printer */}
        <Card className="p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3 text-center">
            <div className="flex justify-end">
              <Badge variant="primary">{state.hardware.printerWidth}</Badge>
            </div>
            {/* 80mm POS Printer Schematic SVG */}
            <svg viewBox="0 0 120 76" className="w-24 h-16 mx-auto" aria-hidden="true">
              <rect x="26" y="6" width="68" height="14" rx="4" fill="#465D52" />
              <rect x="16" y="14" width="88" height="44" rx="9" fill="#2A4236" />
              <rect x="38" y="28" width="44" height="42" rx="4" fill="#FFFFFF" stroke="#D1DBD5" strokeWidth="1.5" />
              <line x1="46" y1="38" x2="74" y2="38" stroke="#9BB4A7" strokeWidth="2" />
              <line x1="46" y1="47" x2="74" y2="47" stroke="#9BB4A7" strokeWidth="2" />
              <line x1="46" y1="56" x2="74" y2="56" stroke="#9BB4A7" strokeWidth="2" />
            </svg>
            <div>
              <div className="text-sm font-bold text-forest-900">
                80 mm POS printer
              </div>
              <p className="text-xs text-ink-muted mt-1">
                Sales bills සහ coconut purchase bills print / reprint කිරීම.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border">
            <Button
              variant="outline"
              size="sm"
              disabled={!sampleSale}
              onClick={() =>
                sampleSale &&
                setTestReceipt({ kind: "sale", bill: sampleSale, isReprint: true })
              }
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Test sales bill</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!samplePurchase}
              onClick={() =>
                samplePurchase &&
                setTestReceipt({
                  kind: "purchase",
                  bill: samplePurchase,
                  isReprint: true,
                })
              }
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Test purchase</span>
            </Button>
          </div>
        </Card>

        {/* 3. Optional Barcode Label Printer */}
        <Card className="p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3 text-center">
            <div className="flex justify-end">
              <Badge variant={state.hardware.labelPrinterEnabled ? "primary" : "gold"}>
                {state.hardware.labelPrinterEnabled ? "Enabled" : "Optional"}
              </Badge>
            </div>
            {/* Label Printer Schematic SVG */}
            <svg viewBox="0 0 120 76" className="w-24 h-16 mx-auto" aria-hidden="true">
              <rect x="16" y="10" width="88" height="48" rx="9" fill="#2A4236" />
              <rect x="28" y="18" width="64" height="12" rx="3" fill="#465D52" />
              <rect x="34" y="34" width="52" height="34" rx="4" fill="#FFFFFF" stroke="#D1DBD5" strokeWidth="1.5" />
              <rect x="40" y="42" width="4" height="18" fill="#163A2B" />
              <rect x="46" y="42" width="2" height="18" fill="#163A2B" />
              <rect x="50" y="42" width="5" height="18" fill="#163A2B" />
              <rect x="57" y="42" width="2" height="18" fill="#163A2B" />
              <rect x="61" y="42" width="4" height="18" fill="#163A2B" />
              <rect x="67" y="42" width="3" height="18" fill="#163A2B" />
              <rect x="72" y="42" width="5" height="18" fill="#163A2B" />
            </svg>
            <div>
              <div className="text-sm font-bold text-forest-900">
                Barcode label printer
              </div>
              <p className="text-xs text-ink-muted mt-1">
                බෝතල්වල අලවන barcode stickers print කිරීම සඳහා optional device එකක්.
              </p>
            </div>
          </div>

          <div className="flex gap-2 pt-2 border-t border-border">
            <Button
              variant="outline"
              size="sm"
              className="flex-1"
              onClick={() =>
                updateHardwareSettings({
                  labelPrinterEnabled: !state.hardware.labelPrinterEnabled,
                })
              }
            >
              <span>
                {state.hardware.labelPrinterEnabled ? "Disable" : "Enable"}
              </span>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              className="flex-1"
              disabled={!state.hardware.labelPrinterEnabled || !sampleProduct}
              onClick={() => setTestLabelOpen(true)}
            >
              <Tag className="w-3.5 h-3.5" />
              <span>Test sticker</span>
            </Button>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>Mill profile &amp; device settings</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Shop / Mill name"
                value={state.hardware.shopName}
                onChange={(e) =>
                  updateHardwareSettings({ shopName: e.target.value })
                }
              />
              <Input
                label="Telephone"
                value={state.hardware.shopPhone}
                onChange={(e) =>
                  updateHardwareSettings({ shopPhone: e.target.value })
                }
              />
            </div>

            <Input
              label="Mill address (printed on 80 mm receipts)"
              value={state.hardware.shopAddress}
              onChange={(e) =>
                updateHardwareSettings({ shopAddress: e.target.value })
              }
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Select
                label="Barcode scanner mode"
                value={state.hardware.scannerMode}
                onChange={(e) =>
                  updateHardwareSettings({
                    scannerMode: e.target.value as
                      | "USB Keyboard Wedge (Enter)"
                      | "Manual Entry",
                  })
                }
              >
                <option value="USB Keyboard Wedge (Enter)">
                  USB Keyboard Wedge (Enter)
                </option>
                <option value="Manual Entry">Manual Entry</option>
              </Select>

              <Select
                label="POS thermal paper width"
                value={state.hardware.printerWidth}
                onChange={(e) =>
                  updateHardwareSettings({
                    printerWidth: e.target.value as "80 mm Thermal" | "58 mm Thermal",
                  })
                }
              >
                <option value="80 mm Thermal">80 mm Thermal</option>
                <option value="58 mm Thermal">58 mm Thermal</option>
              </Select>
            </div>

            <div className="flex flex-wrap gap-6 pt-1">
              <label className="flex items-center gap-2 text-xs text-ink-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={state.hardware.autoPrintReceipt}
                  onChange={(e) =>
                    updateHardwareSettings({ autoPrintReceipt: e.target.checked })
                  }
                  className="accent-primary"
                />
                <span>Open receipt preview after sale / purchase</span>
              </label>

              <label className="flex items-center gap-2 text-xs text-ink-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={state.hardware.labelPrinterEnabled}
                  onChange={(e) =>
                    updateHardwareSettings({
                      labelPrinterEnabled: e.target.checked,
                    })
                  }
                  className="accent-primary"
                />
                <span>Enable barcode label printing</span>
              </label>
            </div>

            <Button variant="primary" size="md" onClick={handleSave}>
              Save settings
            </Button>
          </CardContent>
        </Card>

        {/* Admin Account & Password Management */}
        <Card className="lg:col-span-5">
          <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-primary" />
              <span>Admin account &amp; password</span>
            </CardTitle>
            <Badge variant="primary">Admin Only</Badge>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleUpdateCredentials} className="space-y-3.5">
              <Input
                label={state.authMode === "supabase" ? "Admin display name" : "Admin username"}
                maxLength={60}
                value={adminUsername}
                onChange={(e) => setAdminUsername(e.target.value)}
                placeholder="Enter Admin name"
              />

              {state.authMode === "supabase" && (
                <Input
                  label="Admin login email"
                  type="email"
                  maxLength={80}
                  autoComplete="email"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="admin@ceylonoilmill.lk"
                />
              )}

              <Input
                label="Current password / PIN"
                type="password"
                maxLength={128}
                autoComplete="current-password"
                value={currentSecret}
                onChange={(e) => setCurrentSecret(e.target.value)}
                placeholder="Enter current password to confirm changes"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="New password / PIN (optional)"
                  type="password"
                  maxLength={128}
                  autoComplete="new-password"
                  value={newSecret}
                  onChange={(e) => setNewSecret(e.target.value)}
                  placeholder={state.authMode === "supabase" ? "Min 6 chars (leave blank to keep)" : "Min 4 chars (leave blank to keep)"}
                />
                <Input
                  label="Confirm new password / PIN"
                  type="password"
                  maxLength={128}
                  autoComplete="new-password"
                  value={confirmSecret}
                  onChange={(e) => setConfirmSecret(e.target.value)}
                  placeholder="Re-type new password"
                />
              </div>

              {credError && (
                <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {credError}
                </p>
              )}

              {credSuccess && (
                <p className="text-xs font-medium text-forest-900 bg-primary-soft border border-primary-border rounded-lg px-3 py-2">
                  {credSuccess}
                </p>
              )}

              <Button
                type="submit"
                variant="primary"
                size="md"
                className="w-full"
                disabled={credSubmitting}
              >
                <ShieldCheck className="w-4 h-4" />
                <span>
                  {credSubmitting ? "Updating..." : "Save Admin login details"}
                </span>
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      {/* Bill Format & Receipt Customizer (Header, Layout & Footer) */}
      <Card>
        <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-primary" />
              <span>Bill format &amp; receipt customizer</span>
            </CardTitle>
            <p className="text-xs text-ink-muted mt-0.5">
              Sales bills සහ Coconut purchase bills වල Header, Body layout, සහ Footer details සියල්ල මෙතනින් වෙනස් කරන්න.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleResetBillFormat}>
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset default</span>
            </Button>
            <Button variant="primary" size="sm" onClick={handleSaveBillFormat}>
              <span>Save bill format</span>
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {billFormatSaved && (
            <div className="mb-4 rounded-lg bg-primary-soft border border-primary-border px-4 py-2 text-xs font-medium text-forest-900">
              {billFormatSaved}
            </div>
          )}

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            {/* Editor Controls */}
            <div className="xl:col-span-7 space-y-5">
              {/* Header Details */}
              <div className="rounded-xl border border-border bg-surface-muted/40 p-4 space-y-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-forest-900">
                    1. Header details
                  </span>
                  <Badge variant="neutral">Top of receipt</Badge>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label="Header title / Business name"
                    maxLength={80}
                    value={state.hardware.shopName}
                    onChange={(e) =>
                      updateHardwareSettings({ shopName: e.target.value })
                    }
                    placeholder="Ceylon Oil Mill"
                  />
                  <Input
                    label="Header tagline / Subtitle"
                    maxLength={100}
                    value={state.hardware.receiptHeaderTagline ?? ""}
                    onChange={(e) =>
                      updateHardwareSettings({
                        receiptHeaderTagline: e.target.value,
                      })
                    }
                    placeholder="Pure Coconut Oil & Copra Mill"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label="Address line"
                    maxLength={140}
                    value={state.hardware.shopAddress}
                    onChange={(e) =>
                      updateHardwareSettings({ shopAddress: e.target.value })
                    }
                    placeholder="No. 42, Mill Road, Kurunegala"
                  />
                  <Input
                    label="Telephone"
                    maxLength={24}
                    value={state.hardware.shopPhone}
                    onChange={(e) =>
                      updateHardwareSettings({ shopPhone: e.target.value })
                    }
                    placeholder="037 224 8910"
                  />
                </div>

                <Input
                  label="Extra header info (Email, Website, BR / VAT No — optional)"
                  maxLength={120}
                  value={state.hardware.receiptHeaderExtra ?? ""}
                  onChange={(e) =>
                    updateHardwareSettings({
                      receiptHeaderExtra: e.target.value,
                    })
                  }
                  placeholder="e.g. BR No: PV-12345 · info@ceylonoilmill.lk"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label="Sales bill title badge"
                    maxLength={50}
                    value={state.hardware.saleBillTitle ?? ""}
                    onChange={(e) =>
                      updateHardwareSettings({ saleBillTitle: e.target.value })
                    }
                    placeholder="SALES RECEIPT"
                  />
                  <Input
                    label="Purchase bill title badge"
                    maxLength={50}
                    value={state.hardware.purchaseBillTitle ?? ""}
                    onChange={(e) =>
                      updateHardwareSettings({
                        purchaseBillTitle: e.target.value,
                      })
                    }
                    placeholder="COCONUT PURCHASE BILL"
                  />
                </div>
              </div>

              {/* Layout & Visibility Options */}
              <div className="rounded-xl border border-border bg-surface-muted/40 p-4 space-y-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-forest-900">
                    2. Layout &amp; visible fields
                  </span>
                  <Badge variant="neutral">{state.hardware.printerWidth}</Badge>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <Select
                    label="Header / Footer align"
                    value={state.hardware.receiptHeaderAlign ?? "center"}
                    onChange={(e) =>
                      updateHardwareSettings({
                        receiptHeaderAlign: e.target.value as BillTextAlign,
                      })
                    }
                  >
                    <option value="center">Center</option>
                    <option value="left">Left</option>
                  </Select>

                  <Select
                    label="Receipt font size"
                    value={state.hardware.billFontSize ?? "standard"}
                    onChange={(e) =>
                      updateHardwareSettings({
                        billFontSize: e.target.value as BillFontSize,
                      })
                    }
                  >
                    <option value="compact">Compact (11 px)</option>
                    <option value="standard">Standard (12 px)</option>
                    <option value="large">Large (13 px)</option>
                  </Select>

                  <Select
                    label="Section divider style"
                    value={state.hardware.billDividerStyle ?? "dashed"}
                    onChange={(e) =>
                      updateHardwareSettings({
                        billDividerStyle: e.target.value as BillDividerStyle,
                      })
                    }
                  >
                    <option value="dashed">Dashed line</option>
                    <option value="solid">Solid line</option>
                    <option value="none">Clean (No line)</option>
                  </Select>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1 text-xs text-ink-secondary">
                  {(
                    [
                      ["showHeaderContact", "Address & phone"],
                      ["showBillTitle", "Bill title badge"],
                      ["showDateTime", "Date & time"],
                      ["showPartyDetails", "Customer / Supplier"],
                      ["showCashierOrRef", "Cashier / Reference"],
                      ["showWeightBreakdown", "Gross & Tare kg"],
                      ["showBarcode", "Code 128 barcode"],
                      ["showSignatureLine", "Signature lines"],
                    ] as const
                  ).map(([key, label]) => (
                    <label
                      key={key}
                      className="flex items-center gap-2 rounded-lg border border-border bg-surface px-2.5 py-2 cursor-pointer hover:border-primary/40"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(
                          state.hardware[key] ??
                            (key === "showSignatureLine" ? false : true)
                        )}
                        onChange={(e) =>
                          updateHardwareSettings({ [key]: e.target.checked })
                        }
                        className="accent-primary"
                      />
                      <span className="truncate">{label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Footer Details */}
              <div className="rounded-xl border border-border bg-surface-muted/40 p-4 space-y-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-forest-900">
                    3. Footer details
                  </span>
                  <Badge variant="neutral">Bottom of receipt</Badge>
                </div>

                <Input
                  label="Footer line 1 (Main greeting / message)"
                  maxLength={120}
                  value={state.hardware.receiptFooterLine1 ?? ""}
                  onChange={(e) =>
                    updateHardwareSettings({
                      receiptFooterLine1: e.target.value,
                    })
                  }
                  placeholder="Thank you for doing business with Ceylon Oil Mill!"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label="Footer line 2 (Note / Sinhala / Return policy)"
                    maxLength={120}
                    value={state.hardware.receiptFooterLine2 ?? ""}
                    onChange={(e) =>
                      updateHardwareSettings({
                        receiptFooterLine2: e.target.value,
                      })
                    }
                    placeholder="Fresh cold-pressed & white coconut oil"
                  />
                  <Input
                    label="Footer line 3 (Extra / Hotline / Website)"
                    maxLength={120}
                    value={state.hardware.receiptFooterLine3 ?? ""}
                    onChange={(e) =>
                      updateHardwareSettings({
                        receiptFooterLine3: e.target.value,
                      })
                    }
                    placeholder="Optional third footer line"
                  />
                </div>
              </div>
            </div>

            {/* Live Bill Preview */}
            <div className="xl:col-span-5 rounded-xl border border-border bg-surface-muted/60 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-forest-900">
                  Live Bill Preview
                </span>
                <div className="inline-flex rounded-lg border border-border bg-surface p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setBillPreviewKind("purchase")}
                    className={cn(
                      "px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors",
                      billPreviewKind === "purchase"
                        ? "bg-forest-900 text-white"
                        : "text-ink-secondary hover:text-ink"
                    )}
                  >
                    Purchase Bill
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillPreviewKind("sale")}
                    className={cn(
                      "px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors",
                      billPreviewKind === "sale"
                        ? "bg-forest-900 text-white"
                        : "text-ink-secondary hover:text-ink"
                    )}
                  >
                    Sales Bill
                  </button>
                </div>
              </div>

              {billPreviewKind === "purchase" && samplePurchase ? (
                <ReceiptSheet
                  target={{
                    kind: "purchase",
                    bill: samplePurchase,
                    isReprint: false,
                  }}
                  hardware={state.hardware}
                  printable={false}
                />
              ) : sampleSale ? (
                <ReceiptSheet
                  target={{
                    kind: "sale",
                    bill: sampleSale,
                    isReprint: false,
                  }}
                  hardware={state.hardware}
                  printable={false}
                />
              ) : null}

              <div className="flex justify-center">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={
                    billPreviewKind === "purchase"
                      ? !samplePurchase
                      : !sampleSale
                  }
                  onClick={() => {
                    if (billPreviewKind === "purchase" && samplePurchase) {
                      setTestReceipt({
                        kind: "purchase",
                        bill: samplePurchase,
                        isReprint: false,
                      });
                    } else if (sampleSale) {
                      setTestReceipt({
                        kind: "sale",
                        bill: sampleSale,
                        isReprint: false,
                      });
                    }
                  }}
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Test print this format</span>
                </Button>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 10 · Offline Sync, Backups & Recovery Tests */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <Card className="lg:col-span-6">
          <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-3">
            <CardTitle className="flex items-center gap-2">
              {isOffline ? (
                <CloudOff className="w-4 h-4 text-gold" />
              ) : (
                <Cloud className="w-4 h-4 text-primary" />
              )}
              <span>Offline-first sync &amp; duplicate prevention</span>
            </CardTitle>
            <Badge variant={isOffline ? "gold" : "primary"}>
              {isOffline ? "Offline Billing Active" : "Online"}
            </Badge>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <p className="text-ink-secondary leading-relaxed">
              Internet connection නැති වෙලාවකත් POS billing දිගටම කරන්න පුළුවන්. සෑම bill එකක්ම unique{" "}
              <code className="text-ink font-mono">clientTxnId</code> එකක් සමඟ local outbox එකේ queue වෙලා online වුණාම stock sync වෙනවා (duplicate transactions වළක්වනවා).
            </p>

            <div className="rounded-xl bg-surface-muted border border-border p-3.5 space-y-1.5">
              <div className="flex justify-between">
                <span className="text-ink-secondary">Cloud target</span>
                <span className="font-semibold text-ink">
                  {supaConfig.configured
                    ? "Supabase PostgreSQL (Connected)"
                    : "Local SQLite/Cache (.env ready for Supabase)"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-secondary">Pending outbox queue</span>
                <span className="font-bold text-ink tabular-nums">
                  {pendingOutbox.length} pending · {(state.syncOutbox ?? []).length} total
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-secondary">Monitoring (Sentry)</span>
                <span className="font-medium text-ink-secondary">
                  {monConfig.dsnPreview}
                </span>
              </div>
            </div>

            {syncNotice && (
              <div className="rounded-lg bg-primary-soft border border-primary-border px-3 py-2 text-forest-900 font-medium">
                {syncNotice}
              </div>
            )}

            <div className="flex flex-wrap gap-2.5">
              <Button
                variant="outline"
                size="sm"
                onClick={toggleSimulateOffline}
              >
                {isOffline ? (
                  <Cloud className="w-3.5 h-3.5 text-primary" />
                ) : (
                  <CloudOff className="w-3.5 h-3.5 text-gold" />
                )}
                <span>
                  {state.simulateOffline
                    ? "Go back online"
                    : "Simulate offline mode"}
                </span>
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={isOffline || syncing}
                onClick={handleSync}
              >
                <RefreshCw className={cn("w-3.5 h-3.5", syncing && "animate-spin")} />
                <span>{syncing ? "Syncing..." : "Sync stock & outbox now"}</span>
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-6">
          <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-3">
            <CardTitle className="flex items-center gap-2">
              <DatabaseBackup className="w-4 h-4 text-primary" />
              <span>Auto-Backup &amp; Daily Google Drive Engine</span>
            </CardTitle>
            {(backupMeta.lastBackupAt || state.lastBackupAt) && (
              <Badge variant="neutral">
                Last {backupMeta.lastBackupAt ?? state.lastBackupAt}
              </Badge>
            )}
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <p className="text-ink-secondary leading-relaxed">
              Rolling local auto-backups run automatically on every change &amp; once daily. Sync daily{" "}
              <code className="text-ink font-mono">.json</code> snapshots straight to your Google Drive folder (Desktop) or Google Drive cloud (Web).
            </p>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-muted border border-border px-3.5 py-2.5">
              <label className="flex items-center gap-2 font-semibold text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={backupMeta.autoDailyEnabled}
                  onChange={(e) => setAutoDailyBackup(e.target.checked)}
                  className="accent-primary"
                />
                <span>Enable automatic daily backup</span>
              </label>
              <span className="text-[11px] text-ink-muted">
                {backupMeta.lastDailyBackupDate
                  ? `Today/Last: ${backupMeta.lastDailyBackupDate}`
                  : "Scheduled daily"}
              </span>
            </div>

            {isDesktop && (
              <div className="rounded-xl border border-primary-border bg-primary-soft/50 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-forest-900">
                    <FolderSync className="w-4 h-4 text-primary" />
                    <span>Google Drive Desktop Folder Sync</span>
                  </div>
                  <Badge variant={customBackupDir ? "primary" : "gold"}>
                    {customBackupDir ? "Folder Linked" : "Local Disk Only"}
                  </Badge>
                </div>
                <p className="text-[11px] text-ink-secondary">
                  Google Drive for Desktop folder (e.g.{" "}
                  <code className="font-mono text-ink">G:\My Drive\Oil Mill Backups</code>) තෝරා දුන්නොත් හැමදාම offline-safe auto backup එක කෙලින්ම Drive වෙත save වේ.
                </p>
                {desktopBackupDir && (
                  <div className="text-[11px] text-ink-muted truncate">
                    Local disk archive: <span className="font-mono">{desktopBackupDir}</span>
                  </div>
                )}
                {customBackupDir && (
                  <div className="text-[11px] text-forest-900 font-medium truncate">
                    Synced folder: <span className="font-mono">{customBackupDir}</span>
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handlePickDriveFolder}
                    disabled={backupBusy}
                  >
                    <FolderSync className="w-3.5 h-3.5" />
                    <span>{customBackupDir ? "Change Drive folder" : "Select Google Drive folder"}</span>
                  </Button>
                  {customBackupDir && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={handleClearDriveFolder}
                      disabled={backupBusy}
                    >
                      Unlink
                    </Button>
                  )}
                </div>
              </div>
            )}

            <div className="rounded-xl border border-border bg-surface-muted/70 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-ink">
                  <HardDriveUpload className="w-4 h-4 text-primary" />
                  <span>Google Drive Cloud Upload (OAuth)</span>
                </div>
                {backupMeta.lastDriveBackupDate && (
                  <Badge variant="primary">
                    Drive: {backupMeta.lastDriveBackupDate}
                  </Badge>
                )}
              </div>
              <div className="flex flex-wrap gap-2 items-end">
                <div className="flex-1 min-w-0 sm:min-w-[200px]">
                  <Input
                    label="Google OAuth Client ID (Web)"
                    value={driveClientId}
                    onChange={(e) => setDriveClientId(e.target.value)}
                    placeholder="xxxx.apps.googleusercontent.com"
                  />
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={backupBusy || isOffline}
                  onClick={() => void handleRunManualBackup(true)}
                >
                  <HardDriveUpload className="w-3.5 h-3.5" />
                  <span>{backupBusy ? "Uploading..." : "Backup to Google Drive"}</span>
                </Button>
              </div>
              {backupMeta.lastDriveFileName && (
                <div className="text-[11px] text-ink-secondary">
                  Last cloud upload: <span className="font-mono">{backupMeta.lastDriveFileName}</span> ({backupMeta.lastDriveBackupAt})
                </div>
              )}
              {backupMeta.lastDriveError && (
                <div className="text-[11px] text-amber-ink">{backupMeta.lastDriveError}</div>
              )}
            </div>

            {backupStatusMsg && (
              <div className="rounded-lg bg-primary-soft border border-primary-border px-3 py-2 text-forest-900 font-medium">
                {backupStatusMsg}
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              onChange={handleRestoreFile}
              className="hidden"
            />

            <div className="flex flex-wrap gap-2.5">
              <Button
                variant="primary"
                size="sm"
                disabled={backupBusy}
                onClick={() => void handleRunManualBackup(false)}
              >
                <DatabaseBackup className="w-3.5 h-3.5" />
                <span>{backupBusy ? "Saving..." : "Backup now"}</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleDownloadBackup}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download JSON</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Restore JSON</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setRecoveryResult(runRecoveryTest())}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Run recovery test</span>
              </Button>
            </div>

            {backupHistory.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  Recent rolling snapshots ({backupHistory.length})
                </div>
                <ul className="divide-y divide-border rounded-xl border border-border bg-surface max-h-40 overflow-y-auto">
                  {backupHistory.slice(0, 5).map((item) => (
                    <li
                      key={item.id}
                      className="px-3 py-2 flex items-center justify-between gap-2 text-[11px]"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-ink truncate">
                          {item.createdAt} · {item.trigger}
                        </div>
                        <div className="text-ink-muted tabular-nums">
                          {item.billsCount} bills · {item.bulkOilL} L · #{item.checksum}
                        </div>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          const res = restoreFromBackup(item.rawStateJson);
                          setBackupHistory(listBackupHistory());
                          setBackupStatusMsg(
                            res.ok
                              ? `Restored snapshot from ${item.createdAt}.`
                              : res.error ?? "Snapshot restore failed."
                          );
                        }}
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Restore</span>
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {recoveryResult && (
              <div
                className={cn(
                  "rounded-xl border p-3.5 space-y-2",
                  recoveryResult.passed
                    ? "bg-primary-soft/60 border-primary-border"
                    : "bg-red-50 border-red-200"
                )}
              >
                <div className="font-bold text-forest-900">
                  Recovery test {recoveryResult.passed ? "PASSED" : "FAILED"} ·{" "}
                  {recoveryResult.checkedAt}
                </div>
                <ul className="space-y-1">
                  {recoveryResult.checks.map((chk) => (
                    <li
                      key={chk.label}
                      className="flex items-center justify-between gap-2"
                    >
                      <span className="text-ink">{chk.label}</span>
                      <Badge variant={chk.ok ? "primary" : "danger"}>
                        {chk.ok ? "OK" : "FAIL"}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* 10 · Technology Stack Matrix */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Server className="w-4 h-4 text-primary" />
            <span>System technology stack &amp; security architecture</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto border border-border rounded-xl">
            <table className="w-full text-xs">
              <thead className="bg-forest-900 text-white">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">Component</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Technology</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {STACK_ROWS.map((row, idx) => (
                  <tr
                    key={row.component}
                    className={idx % 2 === 1 ? "bg-surface-muted/40" : "bg-surface"}
                  >
                    <td className="px-4 py-2 font-semibold text-ink">
                      {row.component}
                    </td>
                    <td className="px-4 py-2 text-ink-secondary">
                      {row.technology}
                    </td>
                    <td className="px-4 py-2 text-right">
                      <Badge variant="primary">{row.status}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Test Receipt Preview */}
      <ReceiptModal
        target={testReceipt}
        onClose={() => setTestReceipt(null)}
      />

      {/* Test Label Sticker Preview */}
      <Modal
        open={testLabelOpen}
        onClose={() => setTestLabelOpen(false)}
        title="Test bottle barcode sticker"
        subtitle="Optional Barcode Label Printer output (Code 128)."
        size="sm"
      >
        {sampleProduct && (
          <div className="space-y-4">
            <div className="print-label-area max-w-[260px] mx-auto border border-dashed border-border rounded-xl p-4 bg-white text-center space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-forest-900">
                {state.hardware.shopName}
              </div>
              <div className="text-sm font-bold text-ink">
                Pure Coconut Oil · {sampleProduct.sizeLabel}
              </div>
              <div className="text-base font-bold text-primary tabular-nums">
                {formatLKR(sampleProduct.priceLkr)}
              </div>
              <Code128Barcode value={sampleProduct.barcode} height={42} />
            </div>

            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                size="md"
                onClick={() => setTestLabelOpen(false)}
              >
                Close
              </Button>
              <Button
                variant="primary"
                size="md"
                onClick={() => triggerIsolatedPrint("label")}
              >
                <Printer className="w-4 h-4" />
                <span>Print test sticker</span>
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
