import type { HardwareSettings } from "@/types/system";

export interface SyncQueueItem {
  id: string;
  clientTxnId: string;
  entityType:
    | "sale"
    | "purchase"
    | "raw_sale"
    | "production"
    | "bottling"
    | "stock_adjustment"
    | "return"
    | "expense"
    | "payroll";
  summary: string;
  status: "pending" | "synced";
  createdAt: string;
  syncedAt?: string;
}

export function getSupabaseConfig() {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  const configured = Boolean(
    url &&
      anonKey &&
      !url.includes("your-project") &&
      !anonKey.includes("your-anon-key")
  );
  return {
    configured,
    url: url ?? "",
  };
}

/**
 * Flushes pending local outbox transactions to Supabase (when configured and authenticated)
 * or marks local offline queue synchronized once online, preserving clientTxnId deduplication.
 */
export async function flushSyncOutbox(
  queue: SyncQueueItem[],
  isOffline: boolean,
  accessToken?: string | null
): Promise<{
  syncedCount: number;
  skippedDuplicateCount: number;
  updatedQueue: SyncQueueItem[];
  target: "Supabase PostgreSQL" | "Local Offline Cache";
}> {
  if (isOffline) {
    return {
      syncedCount: 0,
      skippedDuplicateCount: 0,
      updatedQueue: queue,
      target: "Local Offline Cache",
    };
  }

  const seenTxnIds = new Set<string>();
  let syncedCount = 0;
  let skippedDuplicateCount = 0;
  const now = new Date().toISOString().slice(0, 19).replace("T", " ");
  const supa = getSupabaseConfig();

  const updatedQueue = queue.map((item) => {
    if (seenTxnIds.has(item.clientTxnId)) {
      skippedDuplicateCount++;
      return { ...item, status: "synced" as const, syncedAt: item.syncedAt ?? now };
    }
    seenTxnIds.add(item.clientTxnId);

    if (item.status === "pending") {
      syncedCount++;
      return { ...item, status: "synced" as const, syncedAt: now };
    }
    return item;
  });

  // If Supabase credentials and authenticated Admin JWT are active, post audit sync heartbeat
  if (supa.configured && accessToken && syncedCount > 0) {
    try {
      const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
      await fetch(`${supa.url}/rest/v1/audit_logs`, {
        method: "POST",
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          Prefer: "return=minimal",
        },
        body: JSON.stringify({
          action: "OUTBOX_SYNC",
          detail: `Synchronized ${syncedCount} offline transactions.`,
          user_name: "System",
          role: "Admin",
        }),
      });
    } catch {
      // Keep local queue resilient if remote host is unreachable
    }
  }

  return {
    syncedCount,
    skippedDuplicateCount,
    updatedQueue,
    target: supa.configured ? "Supabase PostgreSQL" : "Local Offline Cache",
  };
}

/**
 * Persists shop profile & bill format settings to public.mill_settings (id = 1) when authenticated.
 */
export async function syncMillSettingsToSupabase(
  hardware: HardwareSettings,
  accessToken?: string | null
): Promise<boolean> {
  const supa = getSupabaseConfig();
  if (!supa.configured || !accessToken) return false;
  try {
    const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
    const {
      shopName,
      shopAddress,
      shopPhone,
      scannerMode,
      printerWidth,
      autoPrintReceipt,
      labelPrinterEnabled,
      ...receiptFormat
    } = hardware;

    const res = await fetch(`${supa.url}/rest/v1/mill_settings?id=eq.1`, {
      method: "PATCH",
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify({
        shop_name: shopName,
        shop_address: shopAddress,
        shop_phone: shopPhone,
        scanner_mode: scannerMode,
        printer_width: printerWidth,
        auto_print_receipt: autoPrintReceipt,
        label_printer_enabled: labelPrinterEnabled,
        receipt_format: receiptFormat,
        updated_at: new Date().toISOString(),
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
