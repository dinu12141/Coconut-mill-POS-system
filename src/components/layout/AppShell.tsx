import { useState, type ReactNode } from "react";
import { GlobalQuickScanPos } from "@/features/pos/GlobalQuickScanPos";
import type { NavRouteId, UserRole } from "@/types/system";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";

interface AppShellProps {
  activeRoute: NavRouteId;
  activeLabel: string;
  userName: string;
  role: UserRole;
  authMode?: "supabase" | "demo";
  onSelectRoute: (route: NavRouteId) => void;
  onLogout: () => void;
  children: ReactNode;
}

export function AppShell({
  activeRoute,
  activeLabel,
  userName,
  role,
  authMode,
  onSelectRoute,
  onLogout,
  children,
}: AppShellProps) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [scanSignal, setScanSignal] = useState<{
    code: string;
    seq: number;
  } | null>(null);

  const handleSelectRoute = (route: NavRouteId) => {
    setMobileNavOpen(false);
    onSelectRoute(route);
  };

  const handleQuickScan = (code: string) => {
    setScanSignal((prev) => ({ code, seq: (prev?.seq ?? 0) + 1 }));
  };

  return (
    <div className="h-screen w-full overflow-hidden bg-canvas text-ink flex">
      {/* Desktop docked sidebar + mobile/tablet slide-over drawer */}
      <Sidebar
        activeRoute={activeRoute}
        role={role}
        onSelectRoute={handleSelectRoute}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col h-full">
        <TopBar
          sectionLabel={activeLabel}
          userName={userName}
          role={role}
          authMode={authMode}
          onLogout={onLogout}
          onOpenMobileNav={() => setMobileNavOpen(true)}
          onQuickScan={handleQuickScan}
        />

        <main className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-5 lg:py-6">
          <div className="w-full">{children}</div>
        </main>
      </div>

      {/* Global USB Barcode Quick-Scan Bill & Instant Print (works from any page) */}
      <GlobalQuickScanPos
        activeRoute={activeRoute}
        externalScanSignal={scanSignal}
      />
    </div>
  );
}
