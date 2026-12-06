import type { Permission } from "@/modules/identity/client";
import type { MsgKey } from "@/modules/platform/client";

/**
 * The main menu, grouped the way the work is done (not the way the code is split):
 * daily work first (Sales, Stock, Purchases), then money (Accounts, Reports), set-up last.
 * Each entry is shown only to roles that may open it; a group with one visible entry is a plain link.
 */
interface MenuLink {
  href: string;
  label: MsgKey;
  /** null = everyone signed in */
  perm: Permission | null;
  /** shown only when the business has this module switched on (for links without a permission of their own) */
  module?: string;
  /** shown only to platform operators */
  platform?: true;
  /** trade businesses (customer bills, no production planning) only, or every other business only */
  trade?: boolean;
}
export interface MenuGroup {
  label: MsgKey;
  /** the group is highlighted on these paths */
  paths: string[];
  links: MenuLink[];
}

const MENU: MenuGroup[] = [
  {
    label: "navHome",
    paths: ["/dashboard"],
    links: [
      // a trader's day starts on the bills home (sales, profit, who owes); a temple's on the EO dashboard
      { href: "/bills", label: "navHome", perm: "billing.view", trade: true },
      { href: "/dashboard", label: "navHome", perm: "dashboard.view", trade: false },
    ],
  },
  {
    label: "navGroupSales",
    paths: ["/sales", "/projections", "/bills"],
    links: [
      { href: "/bills?tab=bills", label: "navBills", perm: "billing.view" },
      { href: "/bills?tab=customers", label: "navCustomers", perm: "billing.view" },
      { href: "/bills?tab=resellers", label: "navResellers", perm: "billing.view" },
      { href: "/sales", label: "navSales", perm: "sales.view" },
      { href: "/projections", label: "navProjections", perm: "projections.view" },
    ],
  },
  {
    label: "navGroupStock",
    paths: ["/inventory", "/bom"],
    links: [
      { href: "/inventory", label: "navInventory", perm: "inventory.view" },
      { href: "/bom", label: "navBom", perm: "bom.view" },
    ],
  },
  {
    label: "navGroupPurchases",
    paths: ["/purchases"],
    links: [
      { href: "/purchases?tab=plan", label: "navBuyPlan", perm: "purchases.view" },
      { href: "/purchases?tab=orders", label: "navOrders", perm: "purchases.view" },
      { href: "/purchases?tab=receipts", label: "navReceipts", perm: "purchases.view" },
      { href: "/purchases?tab=vendors", label: "navVendors", perm: "purchases.view" },
    ],
  },
  {
    label: "navGroupAccounts",
    paths: ["/accounts"],
    links: [
      { href: "/accounts?tab=money", label: "navCashBank", perm: "accounts.view" },
      { href: "/accounts?tab=daybook", label: "navDayBook", perm: "accounts.view" },
      { href: "/accounts?tab=reports", label: "navStatements", perm: "accounts.view" },
      { href: "/accounts?tab=chart", label: "navChart", perm: "accounts.view" },
    ],
  },
  {
    label: "navGroupPayments",
    paths: ["/payments"],
    links: [
      { href: "/payments?tab=dashboard", label: "navPayDashboard", perm: "payments.view" },
      { href: "/payments?tab=receive", label: "navToReceive", perm: "payments.view" },
      { href: "/payments?tab=pay", label: "navToPay", perm: "payments.view" },
      { href: "/payments?tab=clients", label: "navClients", perm: "payments.view" },
    ],
  },
  { label: "navReports", paths: ["/reports"], links: [{ href: "/reports", label: "navReports", perm: "reports.view" }] },
  { label: "navApprovals", paths: ["/approvals"], links: [{ href: "/approvals", label: "navApprovals", perm: null, module: "approvals" }] },
  { label: "navMessages", paths: ["/messages"], links: [{ href: "/messages", label: "navMessages", perm: "messages.view" }] },
  {
    label: "navGroupSetup",
    paths: ["/masters", "/users", "/settings"],
    links: [
      { href: "/masters/finished-goods", label: "navProducts", perm: "masters.view" },
      { href: "/masters/prices", label: "navPrices", perm: "masters.view" },
      { href: "/masters/raw-materials", label: "navRawMaterials", perm: "masters.view" },
      { href: "/masters/packing-materials", label: "navPacking", perm: "masters.view" },
      { href: "/masters/units", label: "navUnits", perm: "masters.view" },
      { href: "/masters/storage", label: "navStorage", perm: "masters.view" },
      { href: "/purchases?tab=vendors", label: "navVendors", perm: "purchases.view" },
      { href: "/payments?tab=clients", label: "navClients", perm: "payments.view" },
      { href: "/users?tab=users", label: "navUsers", perm: "users.manage" },
      { href: "/users?tab=access", label: "navAccess", perm: "users.manage" },
      { href: "/users?tab=entities", label: "navEntities", perm: "users.manage" },
      { href: "/settings", label: "navSettings", perm: "settings.edit" },
      { href: "/platform", label: "navPlatform", perm: null, platform: true },
    ],
  },
];

/** Who is looking: their permissions (already limited to the plan), the business's modules, operator or not. */
export interface Viewer {
  can: (p: Permission) => boolean;
  modules: string[];
  isPlatformAdmin: boolean;
}

/** A trading business: customer bills, and no production planning. */
export const isTrade = (modules: string[]) => modules.includes("billing") && !modules.includes("projections");

/** The groups and links this person may see. */
export function visibleMenu(v: Viewer): MenuGroup[] {
  const trade = isTrade(v.modules);
  const shown = (l: MenuLink) =>
    l.platform ? v.isPlatformAdmin : (l.perm === null || v.can(l.perm)) && (!l.module || v.modules.includes(l.module)) && (l.trade === undefined || l.trade === trade);
  return MENU.map((g) => ({ ...g, links: g.links.filter(shown) })).filter((g) => g.links.length);
}

/**
 * The group to highlight for the page being shown: the one with a link to exactly this page
 * (the trade home /bills belongs to Home, /bills?tab=bills to Sales), else the one owning the path.
 */
export function activeGroup(groups: MenuGroup[], path: string, here: string): MenuGroup | undefined {
  return groups.find((g) => g.links.some((l) => l.href === here)) ?? groups.find((g) => g.paths.some((p) => path.startsWith(p)));
}

/** The first screen this person may open (home page): for a trader the bills home, which comes first. */
export function homeFor(v: Viewer): string {
  return visibleMenu(v)[0]?.links[0]?.href ?? "/account";
}
