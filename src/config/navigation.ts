import { getAllowedRolesForRoute } from "@/lib/rbac";
import type { NavItem, ScreenRegistryEntry } from "@/types/system";

/**
 * 16 sidebar navigation modules matching Section 01 (System UI/UX design direction)
 * with RBAC roles derived centrally from src/lib/rbac.ts.
 */
export const NAV_ITEMS: NavItem[] = [
  {
    id: "overview",
    label: "Overview",
    description: "Monitor your mill's daily performance.",
    roles: getAllowedRolesForRoute("overview"),
    plannedScreens: ["02 Dashboard"],
  },
  {
    id: "sales-pos",
    label: "Sales POS",
    description: "Barcode scan & bottle sales counter.",
    roles: getAllowedRolesForRoute("sales-pos"),
    plannedScreens: ["03 Sales POS", "18 Checkout", "19 Receipt", "23 Returns & Refunds"],
  },
  {
    id: "purchasing",
    label: "Purchasing",
    description: "KG-based coconut purchasing by gross & tare weight.",
    roles: getAllowedRolesForRoute("purchasing"),
    plannedScreens: ["04 Purchase POS", "20 Purchase Prices"],
  },
  {
    id: "oil-stock",
    label: "Oil stock",
    description: "Bulk oil (L) and packaged bottle stock.",
    roles: getAllowedRolesForRoute("oil-stock"),
    plannedScreens: ["05 Oil Inventory", "22 Stock Adjustment"],
  },
  {
    id: "raw-materials",
    label: "Raw materials",
    description: "Amu pol, DC coconut, and Koppara KG stock & raw sales.",
    roles: getAllowedRolesForRoute("raw-materials"),
    plannedScreens: ["06 Raw Materials"],
  },
  {
    id: "products-prices",
    label: "Products & prices",
    description: "Bottle sizes, Code 128 barcodes, and LKR pricing.",
    roles: getAllowedRolesForRoute("products-prices"),
    plannedScreens: ["09 Products & Prices", "21 Product Creation"],
  },
  {
    id: "sales-history",
    label: "Sales history",
    description: "Completed sales bills and receipt reprints.",
    roles: getAllowedRolesForRoute("sales-history"),
    plannedScreens: ["10 Sales History", "19 Receipt"],
  },
  {
    id: "suppliers",
    label: "Suppliers",
    description: "Coconut suppliers and payable balances.",
    roles: getAllowedRolesForRoute("suppliers"),
    plannedScreens: ["11 Suppliers"],
  },
  {
    id: "expenses",
    label: "Expenses",
    description: "Mill operating expenses and categories.",
    roles: getAllowedRolesForRoute("expenses"),
    plannedScreens: ["12 Expenses"],
  },
  {
    id: "staff-payroll",
    label: "Staff & payroll",
    description: "Monthly salaries, daily wages, overtime & advances.",
    roles: getAllowedRolesForRoute("staff-payroll"),
    plannedScreens: ["13 Staff & Payroll"],
  },
  {
    id: "profit-loss",
    label: "Profit & loss",
    description: "Monthly P&L with COGS, expenses & salaries.",
    roles: getAllowedRolesForRoute("profit-loss"),
    plannedScreens: ["14 Profit & Loss"],
  },
  {
    id: "cash-register",
    label: "Cash register",
    description: "Cash inflows, outflows, and shift reconciliation.",
    roles: getAllowedRolesForRoute("cash-register"),
    plannedScreens: ["15 Cash Register"],
  },
  {
    id: "reports",
    label: "Reports",
    description: "Daily/monthly exports, yield & audit logs.",
    roles: getAllowedRolesForRoute("reports"),
    plannedScreens: ["16 Reports"],
  },
  {
    id: "settings",
    label: "Settings",
    description: "Printer, scanner, roles & UI design direction.",
    roles: getAllowedRolesForRoute("settings"),
    plannedScreens: ["01 Login", "17 Settings"],
  },
];

/**
 * Exact 23 screens from Section 02 ("02. Full system screens — 23 screens") in order.
 */
export const SCREEN_REGISTRY: ScreenRegistryEntry[] = [
  { no: "01", screen: "Login", functionDesc: "Admin සහ staff login", route: "overview", subView: "login" },
  { no: "02", screen: "Dashboard", functionDesc: "සම්පූර්ණ ව්‍යාපාරයේ තත්ත්වය", route: "overview" },
  { no: "03", screen: "Sales POS", functionDesc: "Barcode scan කර තෙල් විකිණීම", route: "sales-pos" },
  { no: "04", screen: "Purchase POS", functionDesc: "පොල් KG අනුව මිලදී ගැනීම", route: "purchasing" },
  { no: "05", screen: "Oil Inventory", functionDesc: "තෙල් ලීටර් සහ බෝතල් stock", route: "oil-stock" },
  { no: "06", screen: "Raw Materials", functionDesc: "අමු පොල්, DC පොල්, කොප්පරා", route: "raw-materials" },
  { no: "09", screen: "Products & Prices", functionDesc: "තෙල් බෝතල් මිල වෙනස් කිරීම", route: "products-prices", adminOnly: true },
  { no: "10", screen: "Sales History", functionDesc: "විකුණුම් සහ බිල්පත්", route: "sales-history" },
  { no: "11", screen: "Suppliers", functionDesc: "පොල් සැපයුම්කරුවන්", route: "suppliers", adminOnly: true },
  { no: "12", screen: "Expenses", functionDesc: "ව්‍යාපාර වියදම්", route: "expenses", adminOnly: true },
  { no: "13", screen: "Staff & Payroll", functionDesc: "වැටුප් සහ අත්තිකාරම්", route: "staff-payroll", adminOnly: true },
  { no: "14", screen: "Profit & Loss", functionDesc: "මාසික ලාභ අලාභ", route: "profit-loss", adminOnly: true },
  { no: "15", screen: "Cash Register", functionDesc: "මුදල් ලැබීම් සහ ගෙවීම්", route: "cash-register" },
  { no: "16", screen: "Reports", functionDesc: "Daily, monthly reports", route: "reports", adminOnly: true },
  { no: "17", screen: "Settings", functionDesc: "Printer, scanner සහ permissions", route: "settings", adminOnly: true },
  { no: "18", screen: "Checkout", functionDesc: "Payment interface", route: "sales-pos", subView: "checkout" },
  { no: "19", screen: "Receipt", functionDesc: "Print සහ reprint", route: "sales-history", subView: "receipt" },
  { no: "20", screen: "Purchase Prices", functionDesc: "පොල් මිල වෙනස් කිරීම", route: "purchasing", subView: "purchase-prices", adminOnly: true },
  { no: "21", screen: "Product Creation", functionDesc: "Barcode සහ bottle sizes", route: "products-prices", subView: "product-creation", adminOnly: true },
  { no: "22", screen: "Stock Adjustment", functionDesc: "තෙල් stock එකතු කිරීම", route: "oil-stock", subView: "stock-adjustment" },
  { no: "23", screen: "Returns & Refunds", functionDesc: "ආපසු ලැබෙන බෝතල්", route: "sales-history", subView: "returns" },
];
