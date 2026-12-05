import { useState, type ReactNode } from "react";
import { Droplets, LayoutDashboard, Menu, Scale, ShoppingBag } from "lucide-react";
import { NAV_ITEMS } from "@/config/navigation";
import { GlobalQuickScanPos } from "@/features/pos/GlobalQuickScanPos";
import { cn } from "@/lib/utils";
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

const MOBILE_QUICK_ROUTES: Array<{
  id: NavRouteId;
  shortLabel: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: "overview", shortLabel: "Home", icon: LayoutDashboard },
  { id: "sales-pos", shortLabel: "Sales", icon: ShoppingBag },
  { id: "purchasing", shortLabel: "Buy", icon: Scale },
  { id: "oil-stock", shortLabel: "Oil", icon: Droplets },
];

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
    <div className="h-dvh w-full overflow-hidden bg-canvas text-ink flex">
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

        <main className="flex-1 overflow-y-auto overflow-x-hidden px-3.5 sm:px-6 lg:px-8 py-4 sm:py-5 lg:py-6">
          <div className="w-full min-w-0">{children}</div>
        </main>

        {/* Mobile Bottom Quick Navigation Bar */}
        <div
          role="region"
          aria-label="Mobile quick navigation"
          className="lg:hidden shrink-0 bg-surface border-t border-border px-1.5 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] grid grid-cols-5 gap-1 z-30"
        >
          {MOBILE_QUICK_ROUTES.map((item) => {
            const Icon = item.icon;
            const navMeta = NAV_ITEMS.find((n) => n.id === item.id);
            const allowed = navMeta ? navMeta.roles.includes(role) : true;
            const isActive = activeRoute === item.id;
            return (
              <button
                key={item.id}
                type="button"
                disabled={!allowed}
                onClick={() => allowed && handleSelectRoute(item.id)}
                className={cn(
                  "flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer",
                  isActive
                    ? "text-forest-900 bg-primary-soft"
                    : allowed
                      ? "text-ink-secondary hover:bg-surface-muted"
                      : "text-ink-muted opacity-50 cursor-not-allowed"
                )}
              >
                <Icon className={cn("w-4 h-4", isActive ? "text-primary" : "text-ink-muted")} />
                <span className="truncate max-w-full px-0.5">{item.shortLabel}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            className="flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-lg text-[11px] font-semibold text-ink-secondary hover:bg-surface-muted transition-colors cursor-pointer"
          >
            <Menu className="w-4 h-4 text-ink-muted" />
            <span>Menu</span>
          </button>
        </div>
      </div>

      {/* Global USB Barcode Quick-Scan Bill & Instant Print (works from any page) */}
      <GlobalQuickScanPos
        activeRoute={activeRoute}
        externalScanSignal={scanSignal}
      />
    </div>
  );
}
