import { useEffect, type ComponentType } from "react";
import {
  Activity,
  Banknote,
  BarChart3,
  Boxes,
  Droplets,
  FileText,
  History,
  LayoutDashboard,
  Lock,
  Receipt,
  Scale,
  Settings,
  ShoppingBag,
  Tag,
  Users,
  X,
} from "lucide-react";
import { NAV_ITEMS } from "@/config/navigation";
import { cn } from "@/lib/utils";
import type { NavRouteId, UserRole } from "@/types/system";

const ROUTE_ICONS: Record<NavRouteId, ComponentType<{ className?: string }>> = {
  overview: LayoutDashboard,
  "sales-pos": ShoppingBag,
  purchasing: Scale,
  "oil-stock": Droplets,
  "raw-materials": Boxes,
  "products-prices": Tag,
  "sales-history": History,
  suppliers: Users,
  expenses: Receipt,
  "staff-payroll": Users,
  "profit-loss": Activity,
  "cash-register": Banknote,
  reports: FileText,
  settings: Settings,
};

interface SidebarProps {
  activeRoute: NavRouteId;
  role: UserRole;
  onSelectRoute: (route: NavRouteId) => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export function Sidebar({
  activeRoute,
  role,
  onSelectRoute,
  mobileOpen = false,
  onCloseMobile,
}: SidebarProps) {
  useEffect(() => {
    if (!mobileOpen || !onCloseMobile) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseMobile();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen, onCloseMobile]);

  const sidebarBody = (
    <aside className="w-[236px] shrink-0 h-full bg-forest-900 text-white flex flex-col border-r border-forest-950/60 select-none">
      {/* Brand Header */}
      <div className="px-5 pt-5 pb-4 border-b border-white/10 flex items-start justify-between gap-2">
        <div>
          <div className="text-[20px] font-bold tracking-[0.04em] leading-none text-white">
            CEYLON
          </div>
          <div className="text-[11px] font-medium tracking-[0.12em] text-[#9BB4A7] mt-1.5 uppercase">
            OIL MILL
          </div>
        </div>
        {mobileOpen && onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="lg:hidden p-1.5 rounded-lg text-[#9BB4A7] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* 16 Navigation Items */}
      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5" aria-label="Primary Navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = ROUTE_ICONS[item.id];
          const isActive = activeRoute === item.id;
          const isAllowed = item.roles.includes(role);

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (isAllowed) onSelectRoute(item.id);
              }}
              disabled={!isAllowed}
              title={
                isAllowed
                  ? item.label
                  : `${item.label} restricted (${item.roles.join(" / ")})`
              }
              className={cn(
                "w-full flex items-center justify-between px-3 py-2.5 lg:py-2 rounded-lg text-[13.5px] font-medium transition-colors text-left",
                isActive
                  ? "bg-forest-700 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                  : isAllowed
                    ? "text-[#C5D6CC] hover:bg-forest-800/80 hover:text-white cursor-pointer"
                    : "text-[#6D8779] opacity-60 cursor-not-allowed"
              )}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon
                  className={cn(
                    "w-4 h-4 shrink-0",
                    isActive ? "text-white" : "text-[#8FA99B]"
                  )}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {!isAllowed && <Lock className="w-3.5 h-3.5 shrink-0 text-[#7E998B]" />}
            </button>
          );
        })}
      </nav>

      {/* Bottom Mill Status */}
      <div className="px-4 py-3 border-t border-white/10 flex items-center justify-between text-[11px] text-[#9BB4A7]">
        <span className="flex items-center gap-1.5">
          <BarChart3 className="w-3.5 h-3.5 text-gold" />
          <span>LKR · POS System</span>
        </span>
        <span className="inline-flex items-center gap-1 text-[#B8CEC2]">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
          v0.1
        </span>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop docked sidebar */}
      <div className="hidden lg:flex h-full shrink-0">{sidebarBody}</div>

      {/* Mobile / tablet slide-over sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 flex h-full shadow-2xl">
            {sidebarBody}
          </div>
        </div>
      )}
    </>
  );
}
