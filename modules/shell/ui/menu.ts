import type { Permission } from "@/modules/identity/client";
import type { MsgKey } from "@/modules/platform/client";

/**
 * The main menu, grouped the way the work is done (not the way the code is split):
 * daily work first (Sales, Stock, Purchases), then money (Accounts, Reports), set-up last.
 * Each entry is shown only to roles that may open it; a group with one visible entry is a plain link.
 */
export interface MenuLink {
  href: string;
  label: MsgKey;
  perm: Permission;
}
export interface MenuGroup {
  label: MsgKey;
  /** the group is highlighted on these paths */
  paths: string[];
  links: MenuLink[];
}

const MENU: MenuGroup[] = [
  { label: "navHome", paths: ["/dashboard"], links: [{ href: "/dashboard", label: "navHome", perm: "dashboard.view" }] },
  {
    label: "navGroupSales",
    paths: ["/sales", "/projections"],
    links: [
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
  { label: "navReports", paths: ["/reports"], links: [{ href: "/reports", label: "navReports", perm: "reports.view" }] },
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
      { href: "/users?tab=users", label: "navUsers", perm: "users.manage" },
      { href: "/users?tab=entities", label: "navEntities", perm: "users.manage" },
      { href: "/settings", label: "navSettings", perm: "settings.edit" },
    ],
  },
];

/** The groups and links this person may see. */
export function visibleMenu(can: (p: Permission) => boolean): MenuGroup[] {
  return MENU.map((g) => ({ ...g, links: g.links.filter((l) => can(l.perm)) })).filter((g) => g.links.length);
}

/** The first screen this person may open (home page). */
export function homeFor(can: (p: Permission) => boolean): string {
  return visibleMenu(can)[0]?.links[0]?.href ?? "/account";
}
