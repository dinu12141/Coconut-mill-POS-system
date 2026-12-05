import { useEffect, useRef, useState, type FormEvent } from "react";
import { LogOut, Menu, ScanBarcode, ShieldCheck, UserRound, X } from "lucide-react";
import { sanitizeSearchQuery } from "@/lib/validation";
import type { UserRole } from "@/types/system";

interface TopBarProps {
  sectionLabel: string;
  userName: string;
  role: UserRole;
  authMode?: "supabase" | "demo";
  onLogout: () => void;
  onOpenMobileNav?: () => void;
  onQuickScan?: (code: string) => void;
}

export function TopBar({
  sectionLabel,
  userName,
  role,
  authMode = "demo",
  onLogout,
  onOpenMobileNav,
  onQuickScan,
}: TopBarProps) {
  const Icon = role === "Admin" || role === "Manager" ? ShieldCheck : UserRound;
  const [quickCode, setQuickCode] = useState("");
  const [mobileScanOpen, setMobileScanOpen] = useState(false);
  const quickScanRef = useRef<HTMLInputElement>(null);
  const mobileScanRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!onQuickScan) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        quickScanRef.current?.focus();
        quickScanRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onQuickScan]);

  useEffect(() => {
    if (mobileScanOpen) {
      mobileScanRef.current?.focus();
    }
  }, [mobileScanOpen]);

  const handleQuickSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = quickCode.trim();
    if (!cleaned || !onQuickScan) return;
    onQuickScan(cleaned);
    setQuickCode("");
    setMobileScanOpen(false);
    quickScanRef.current?.blur();
    mobileScanRef.current?.blur();
  };

  return (
    <header className="shrink-0 bg-surface border-b border-border">
      <div className="h-14 px-3.5 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-3">
        {/* Breadcrumb + Mobile Sidebar Trigger */}
        <div className="flex items-center gap-2 sm:gap-2.5 text-[13px] min-w-0">
          {onOpenMobileNav && (
            <button
              type="button"
              onClick={onOpenMobileNav}
              aria-label="Open navigation menu"
              className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg border border-border bg-surface-muted text-ink hover:bg-surface shrink-0 cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
          )}
          <span className="hidden sm:inline text-ink-muted">Workspace</span>
          <span className="hidden sm:inline text-ink-muted">/</span>
          <span className="font-semibold sm:font-medium text-ink truncate">
            {sectionLabel}
          </span>
        </div>

        {/* Center / Right Quick Barcode Scanner (Works on ANY page, shortcut F2) */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          {onQuickScan && (
            <>
              <button
                type="button"
                onClick={() => setMobileScanOpen((v) => !v)}
                aria-label="Quick scan barcode"
                title="Quick scan or type a barcode"
                className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg border border-border bg-surface-muted text-primary hover:bg-surface shrink-0 cursor-pointer"
              >
                <ScanBarcode className="w-4 h-4" />
              </button>

              <form onSubmit={handleQuickSubmit} className="hidden md:flex items-center">
                <div className="relative">
                  <ScanBarcode className="w-3.5 h-3.5 text-primary absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    ref={quickScanRef}
                    type="text"
                    maxLength={40}
                    value={quickCode}
                    onChange={(e) => setQuickCode(sanitizeSearchQuery(e.target.value, 40))}
                    placeholder="Scan barcode anywhere (F2)…"
                    title="Scan or type a bottle barcode from any page, then press Enter to bill & print"
                    className="w-56 lg:w-64 h-8 pl-8 pr-2.5 rounded-lg border border-border bg-surface-muted text-xs text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-primary/30 focus:bg-surface"
                  />
                </div>
              </form>
            </>
          )}

          <div
            className="inline-flex items-center gap-1 sm:gap-1.5 rounded-lg border border-border bg-surface-muted px-2 sm:px-2.5 py-1 text-xs font-medium text-ink"
            title={`Authenticated session (${authMode === "supabase" ? "Supabase Auth" : "Demo Mode"})`}
          >
            <Icon className="w-3.5 h-3.5 text-primary shrink-0" />
            <span className="hidden sm:inline">{role}</span>
            <span className="hidden sm:inline text-ink-muted">·</span>
            <span className="text-ink-secondary truncate max-w-[78px] sm:max-w-[140px]">
              {userName}
            </span>
            {authMode === "demo" && (
              <span className="hidden sm:inline-block ml-1 px-1.5 py-0.5 rounded bg-amber-bg text-amber-ink text-[10px] font-semibold">
                Local
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onLogout}
            aria-label="Sign out"
            title={`Signed in as ${userName} (${role}). Sign out or switch user.`}
            className="inline-flex items-center justify-center gap-1.5 h-9 sm:h-auto px-2 sm:px-2.5 sm:py-1.5 rounded-lg text-xs font-medium text-ink-muted hover:text-ink hover:bg-surface-muted border border-transparent hover:border-border transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </div>

      {/* Mobile inline quick-scan bar */}
      {onQuickScan && mobileScanOpen && (
        <form
          onSubmit={handleQuickSubmit}
          className="md:hidden px-3.5 pb-2.5 flex items-center gap-2"
        >
          <div className="relative flex-1 min-w-0">
            <ScanBarcode className="w-4 h-4 text-primary absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              ref={mobileScanRef}
              type="text"
              maxLength={40}
              value={quickCode}
              onChange={(e) => setQuickCode(sanitizeSearchQuery(e.target.value, 40))}
              placeholder="Enter barcode or bottle size…"
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-border bg-surface-muted text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-primary/30 focus:bg-surface"
            />
          </div>
          <button
            type="submit"
            className="h-9 px-3 rounded-lg bg-primary text-white text-xs font-semibold shrink-0 cursor-pointer"
          >
            Bill
          </button>
          <button
            type="button"
            onClick={() => setMobileScanOpen(false)}
            aria-label="Close quick scan"
            className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-border text-ink-muted hover:text-ink shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </form>
      )}
    </header>
  );
}
