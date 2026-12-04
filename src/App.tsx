import { lazy, Suspense, useEffect, useState } from "react";
import { ShieldAlert } from "lucide-react";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { AppShell } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { NAV_ITEMS } from "@/config/navigation";
import { LoginScreen } from "@/features/auth/LoginScreen";
import { OverviewScreen } from "@/features/overview/OverviewScreen";
import { SalesPosScreen } from "@/features/pos/SalesPosScreen";
import { PurchasingScreen } from "@/features/purchasing/PurchasingScreen";
import { isSessionValid } from "@/lib/authService";
import { canAccessRoute } from "@/lib/rbac";
import { useMillStore } from "@/store/millStore";
import type { NavRouteId } from "@/types/system";

const CashRegisterScreen = lazy(() =>
  import("@/features/finance/CashRegisterScreen").then((m) => ({
    default: m.CashRegisterScreen,
  }))
);
const ExpensesScreen = lazy(() =>
  import("@/features/finance/ExpensesScreen").then((m) => ({
    default: m.ExpensesScreen,
  }))
);
const ProfitLossScreen = lazy(() =>
  import("@/features/finance/ProfitLossScreen").then((m) => ({
    default: m.ProfitLossScreen,
  }))
);
const StaffPayrollScreen = lazy(() =>
  import("@/features/finance/StaffPayrollScreen").then((m) => ({
    default: m.StaffPayrollScreen,
  }))
);
const OilStockScreen = lazy(() =>
  import("@/features/inventory/OilStockScreen").then((m) => ({
    default: m.OilStockScreen,
  }))
);
const RawMaterialsScreen = lazy(() =>
  import("@/features/inventory/RawMaterialsScreen").then((m) => ({
    default: m.RawMaterialsScreen,
  }))
);
const ProductsScreen = lazy(() =>
  import("@/features/products/ProductsScreen").then((m) => ({
    default: m.ProductsScreen,
  }))
);
const ReportsScreen = lazy(() =>
  import("@/features/reports/ReportsScreen").then((m) => ({
    default: m.ReportsScreen,
  }))
);
const SalesHistoryScreen = lazy(() =>
  import("@/features/sales/SalesHistoryScreen").then((m) => ({
    default: m.SalesHistoryScreen,
  }))
);
const SettingsScreen = lazy(() =>
  import("@/features/settings/SettingsScreen").then((m) => ({
    default: m.SettingsScreen,
  }))
);
const SuppliersScreen = lazy(() =>
  import("@/features/suppliers/SuppliersScreen").then((m) => ({
    default: m.SuppliersScreen,
  }))
);

export function App() {
  const {
    state,
    logout,
    touchActivity,
    recordUnauthorizedAccess,
  } = useMillStore();
  const [activeRoute, setActiveRoute] = useState<NavRouteId>("overview");

  useEffect(() => {
    if (!state.isAuthenticated) return;
    const onActivity = () => touchActivity();
    window.addEventListener("pointerdown", onActivity, { passive: true });
    window.addEventListener("keydown", onActivity, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", onActivity);
      window.removeEventListener("keydown", onActivity);
    };
  }, [state.isAuthenticated, touchActivity]);

  const sessionCheck = isSessionValid(state.sessionExpiresAt, state.lastActivityAt);
  if (!state.isAuthenticated || !sessionCheck.valid) {
    return <LoginScreen />;
  }

  const activeItem =
    NAV_ITEMS.find((item) => item.id === activeRoute) ?? NAV_ITEMS[0];
  const isRouteAllowed = canAccessRoute(state.role, activeRoute);

  const handleSelectRoute = (nextRoute: NavRouteId) => {
    if (!canAccessRoute(state.role, nextRoute)) {
      recordUnauthorizedAccess(nextRoute, "Route not permitted for role");
      return;
    }
    touchActivity();
    setActiveRoute(nextRoute);
  };

  const handleLogout = () => {
    setActiveRoute("overview");
    logout();
  };

  const renderActiveScreen = () => {
    if (!isRouteAllowed) {
      return (
        <Card className="border-red-200 bg-red-50/40 max-w-lg mx-auto mt-10">
          <CardContent className="p-6 space-y-3">
            <div className="flex items-center gap-2 text-red-700 font-semibold text-base">
              <ShieldAlert className="w-5 h-5" />
              <span>Access Restricted ({state.role})</span>
            </div>
            <p className="text-sm text-ink-secondary">
              Your current role ({state.role}) is not authorized to open {activeItem.label}.
            </p>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => setActiveRoute("overview")}
            >
              Return to Overview
            </Button>
          </CardContent>
        </Card>
      );
    }

    switch (activeRoute) {
      case "overview":
        return <OverviewScreen onNavigate={handleSelectRoute} />;
      case "sales-pos":
        return <SalesPosScreen onNavigate={handleSelectRoute} />;
      case "purchasing":
        return <PurchasingScreen onNavigate={handleSelectRoute} />;
      case "oil-stock":
        return <OilStockScreen onNavigate={handleSelectRoute} />;
      case "raw-materials":
        return <RawMaterialsScreen onNavigate={handleSelectRoute} />;
      case "products-prices":
        return <ProductsScreen />;
      case "sales-history":
        return <SalesHistoryScreen />;
      case "suppliers":
        return <SuppliersScreen />;
      case "expenses":
        return <ExpensesScreen />;
      case "staff-payroll":
        return <StaffPayrollScreen />;
      case "profit-loss":
        return <ProfitLossScreen />;
      case "cash-register":
        return <CashRegisterScreen />;
      case "reports":
        return <ReportsScreen />;
      case "settings":
        return <SettingsScreen />;
    }
  };

  return (
    <AppShell
      activeRoute={activeRoute}
      activeLabel={activeItem.label}
      userName={state.currentUserName}
      role={state.role}
      authMode={state.authMode}
      onSelectRoute={handleSelectRoute}
      onLogout={handleLogout}
    >
      <ErrorBoundary
        inline
        key={activeRoute}
        onReset={() => setActiveRoute("overview")}
      >
        <Suspense
          fallback={
            <div className="p-6 text-xs text-ink-secondary">
              Loading module...
            </div>
          }
        >
          {renderActiveScreen()}
        </Suspense>
      </ErrorBoundary>
    </AppShell>
  );
}

export default App;
