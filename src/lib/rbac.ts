import type { NavRouteId, UserRole } from "@/types/system";

export type PermissionAction =
  | "view:dashboard"
  | "view:financial-kpis"
  | "pos:sell"
  | "pos:checkout"
  | "pos:return"
  | "pos:void"
  | "pos:reprint"
  | "purchase:create"
  | "purchase:void"
  | "purchase:override-rate"
  | "purchase:edit-rates"
  | "stock:view-oil"
  | "stock:adjust-oil"
  | "stock:view-raw"
  | "production:record"
  | "bottling:record"
  | "products:manage"
  | "suppliers:manage"
  | "expenses:manage"
  | "payroll:manage"
  | "pnl:view"
  | "cash:manage"
  | "reports:view"
  | "settings:manage"
  | "backup:manage";

const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<PermissionAction>> = {
  Admin: new Set<PermissionAction>([
    "view:dashboard",
    "view:financial-kpis",
    "pos:sell",
    "pos:checkout",
    "pos:return",
    "pos:void",
    "pos:reprint",
    "purchase:create",
    "purchase:void",
    "purchase:override-rate",
    "purchase:edit-rates",
    "stock:view-oil",
    "stock:adjust-oil",
    "stock:view-raw",
    "production:record",
    "bottling:record",
    "products:manage",
    "suppliers:manage",
    "expenses:manage",
    "payroll:manage",
    "pnl:view",
    "cash:manage",
    "reports:view",
    "settings:manage",
    "backup:manage",
  ]),
  Manager: new Set<PermissionAction>([
    "view:dashboard",
    "view:financial-kpis",
    "pos:sell",
    "pos:checkout",
    "pos:return",
    "pos:void",
    "pos:reprint",
    "purchase:create",
    "purchase:void",
    "purchase:override-rate",
    "purchase:edit-rates",
    "stock:view-oil",
    "stock:adjust-oil",
    "stock:view-raw",
    "production:record",
    "bottling:record",
    "products:manage",
    "suppliers:manage",
    "expenses:manage",
    "payroll:manage",
    "pnl:view",
    "cash:manage",
    "reports:view",
  ]),
  Cashier: new Set<PermissionAction>([
    "view:dashboard",
    "pos:sell",
    "pos:checkout",
    "pos:return",
    "pos:reprint",
    "purchase:create",
    "stock:view-oil",
    "stock:view-raw",
    "cash:manage",
  ]),
  Staff: new Set<PermissionAction>([
    "view:dashboard",
    "stock:view-oil",
    "stock:view-raw",
    "production:record",
    "bottling:record",
  ]),
};

export const ROUTE_REQUIRED_PERMISSION: Record<NavRouteId, PermissionAction> = {
  overview: "view:dashboard",
  "sales-pos": "pos:sell",
  purchasing: "purchase:create",
  "oil-stock": "stock:view-oil",
  "raw-materials": "stock:view-raw",
  "products-prices": "products:manage",
  "sales-history": "pos:reprint",
  suppliers: "suppliers:manage",
  expenses: "expenses:manage",
  "staff-payroll": "payroll:manage",
  "profit-loss": "pnl:view",
  "cash-register": "cash:manage",
  reports: "reports:view",
  settings: "settings:manage",
};

export function hasPermission(role: UserRole, action: PermissionAction): boolean {
  return ROLE_PERMISSIONS[role]?.has(action) ?? false;
}

export function canAccessRoute(role: UserRole, route: NavRouteId): boolean {
  const required = ROUTE_REQUIRED_PERMISSION[route];
  return hasPermission(role, required);
}

export function getAllowedRolesForRoute(route: NavRouteId): UserRole[] {
  const roles: UserRole[] = ["Admin", "Manager", "Cashier", "Staff"];
  return roles.filter((r) => canAccessRoute(r, route));
}
