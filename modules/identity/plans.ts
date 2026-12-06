import { msg } from "@/modules/platform/client";
import { MODULES, PERMISSIONS, type Permission } from "./permissions";

/**
 * Plans: which modules a business (tenant) gets. A person's real permissions in an entity are
 * their role's permissions limited to the modules switched on for its business, so menus, pages
 * and API checks all follow the plan without any module knowing about plans. The platform
 * operator picks the plan and can switch single modules on or off (later: what a customer pays for).
 */

/** Stable keys for the permission modules (the names in PERMISSIONS are wording and may change). */
export const MODULE_KEYS: Record<string, string> = {
  Projections: "projections",
  "Master data": "masters",
  Production: "production",
  Inventory: "inventory",
  "Daily sales": "daily_sales",
  Purchases: "purchases",
  Payments: "payments",
  "Customer bills": "billing",
  Reports: "reports",
  Administration: "admin",
  Accounts: "accounts",
  Approvals: "approvals",
  "WhatsApp & email": "messages",
};

/** Users, roles and settings: every business needs them. */
export const ALWAYS_ON = ["admin"];

export interface PlanDef {
  name: string;
  description: string;
  modules: string[];
}

export const PLANS: Record<string, PlanDef> = {
  temple: {
    name: "Temple",
    description: "Prasadam planning and production, daily counter sales, purchases, stock, payments and books, with approvals by the EO",
    modules: ["projections", "masters", "production", "inventory", "daily_sales", "purchases", "payments", "reports", "admin", "accounts", "approvals", "messages"],
  },
  trade: {
    name: "Trade (shop or distributor)",
    description: "Buy and sell goods on credit: customer bills with prices by area or buyer, stock, dues with WhatsApp reminders, resellers and profit",
    modules: ["masters", "inventory", "purchases", "billing", "payments", "reports", "admin", "accounts", "messages"],
  },
};

export const ALL_MODULE_KEYS: string[] = MODULES.map((m) => MODULE_KEYS[m]);

/** The modules a plan starts with ("custom" = whatever the operator picks). */
export function planModules(plan: string): string[] {
  return [...new Set([...(PLANS[plan]?.modules ?? ALL_MODULE_KEYS), ...ALWAYS_ON])];
}

/** The permissions a business's modules allow. */
export function permissionsFor(modules: Iterable<string>): Set<Permission> {
  const on = new Set([...modules, ...ALWAYS_ON]);
  return new Set(PERMISSIONS.filter((p) => on.has(MODULE_KEYS[p.module])).map((p) => p.code));
}

/**
 * The modules in plain words, for the platform console: what the business's people will see
 * when it is on. Order = the order of the main menu.
 */
export interface ModuleInfo {
  key: string;
  name: string;
  /** what the owner and staff get, in their words */
  sees: string;
}

export const MODULE_INFO: ModuleInfo[] = [
  { key: "billing", name: msg("Customer bills"), sees: msg("Bills on credit, prices by area or buyer, customer statements and resellers") },
  { key: "daily_sales", name: msg("Daily counter sales"), sees: msg("What was sold at the counter each day, typed in or read from the paper sheet") },
  { key: "projections", name: msg("Monthly projections"), sees: msg("How much of each product to make each month, from the paper form or typed in") },
  { key: "inventory", name: msg("Stock"), sees: msg("What is in the store: batches, expiry, goods in and out") },
  { key: "production", name: msg("Recipes and production"), sees: msg("What goes into each product, and recording what was made") },
  { key: "purchases", name: msg("Purchases"), sees: msg("Vendors, what to buy, purchase orders and goods received") },
  { key: "accounts", name: msg("Accounts"), sees: msg("Cash and bank, day book, ledgers and statements") },
  { key: "payments", name: msg("Payments"), sees: msg("Money to pay vendors and to collect from customers, by due date") },
  { key: "reports", name: msg("Reports"), sees: msg("Home dashboard, reports and downloads") },
  { key: "approvals", name: msg("Approvals"), sees: msg("Changes made by staff wait for the owner or EO to approve them") },
  { key: "messages", name: msg("WhatsApp & email"), sees: msg("Payment reminders on WhatsApp and the WhatsApp assistant (bills, payments, dues by message)") },
  { key: "masters", name: msg("Items and prices"), sees: msg("Products, materials, units and selling prices") },
  { key: "admin", name: msg("Users and settings"), sees: msg("People, roles and the business's settings. Always on.") },
];

/**
 * Whether a business may switch a module on. Today everything is free: a module outside the
 * plan is an "extra" that can still be switched on. When plans become paid, this is the one
 * place that says no (and why), and the console and API follow it.
 */
export function moduleAccess(plan: string, key: string): { included: boolean; allowed: boolean; reason: string | null } {
  const included = ALWAYS_ON.includes(key) || (PLANS[plan]?.modules ?? ALL_MODULE_KEYS).includes(key);
  return { included, allowed: true, reason: null };
}
