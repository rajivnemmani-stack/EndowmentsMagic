import { describe, expect, it } from "vitest";
import { permissionsFor, planModules } from "@/modules/identity/plans";
import { activeGroup, currentLink, homeFor, pathAllowed, visibleMenu } from "@/modules/shell/ui/menu";
import type { Permission } from "@/modules/identity/client";

const viewer = (plan: string) => {
  const modules = planModules(plan);
  const perms = permissionsFor(modules);
  return { can: (p: Permission) => perms.has(p), modules, isPlatformAdmin: false };
};

describe("main menu by plan", () => {
  it("a trader lands on the bills home, a temple on the dashboard", () => {
    expect(homeFor(viewer("trade"))).toBe("/bills");
    expect(homeFor(viewer("temple"))).toBe("/dashboard");
  });

  it("shows a trader only what the trade plan has", () => {
    const hrefs = visibleMenu(viewer("trade")).flatMap((g) => g.links.map((l) => l.href));
    expect(hrefs).toContain("/bills?tab=customers");
    expect(hrefs).not.toContain("/dashboard");
    expect(hrefs.some((h) => h.startsWith("/projections") || h.startsWith("/sales") || h.startsWith("/bom"))).toBe(false);
  });

  it("highlights Home on the bills home and Sales on the bill list", () => {
    const groups = visibleMenu(viewer("trade"));
    expect(activeGroup(groups, "/bills", "/bills")?.label).toBe("navHome");
    expect(activeGroup(groups, "/bills", "/bills?tab=bills")?.label).toBe("navGroupSales");
    expect(activeGroup(groups, "/bills", "/bills?tab=bills&bill=3")?.label).toBe("navGroupSales");
  });

  it("gives a trader exactly his menu: nothing of a temple's", () => {
    const menu = visibleMenu(viewer("trade")).map((g) => [g.label, g.links.map((l) => l.href)]);
    expect(menu).toEqual([
      ["navHome", ["/bills"]],
      ["navGroupSales", ["/bills?tab=bills", "/bills?tab=customers", "/bills?tab=resellers"]],
      ["navGroupStock", ["/inventory"]],
      ["navGroupPurchases", ["/purchases?tab=receipts", "/spent", "/purchases?tab=vendors"]],
      ["navReports", ["/reports"]],
      ["navMessages", ["/messages"]],
      ["navGroupSetup", ["/masters/finished-goods", "/masters/prices", "/users?tab=users", "/settings"]],
    ]);
  });

  it("keeps a temple's menu as it was", () => {
    const hrefs = visibleMenu(viewer("temple")).flatMap((g) => g.links.map((l) => l.href));
    for (const h of ["/dashboard", "/projections", "/sales", "/bom", "/purchases?tab=plan", "/accounts?tab=money", "/masters/raw-materials", "/payments?tab=clients"]) expect(hrefs).toContain(h);
  });
});

describe("which screens a business may open", () => {
  it("a trader: only the screens of his menu, and his own account", () => {
    for (const p of ["/", "/bills", "/inventory", "/purchases", "/reports", "/messages", "/masters/finished-goods", "/masters/prices", "/users", "/settings", "/account"]) expect(pathAllowed("trade", p), p).toBe(true);
    for (const p of ["/dashboard", "/projections", "/sales", "/bom", "/accounts", "/payments", "/approvals", "/masters/raw-materials", "/masters/units", "/masters/storage", "/billsx"]) expect(pathAllowed("trade", p), p).toBe(false);
  });

  it("a temple: every screen", () => {
    for (const p of ["/dashboard", "/projections", "/bills", "/masters/units"]) expect(pathAllowed("temple", p)).toBe(true);
  });
});

describe("the screen's name under the business name", () => {
  it("is the menu entry being shown", () => {
    const groups = visibleMenu(viewer("trade"));
    expect(currentLink(groups, "/bills", "/bills")?.label).toBe("navHome");
    expect(currentLink(groups, "/bills", "/bills?tab=customers")?.label).toBe("navCustomers");
    expect(currentLink(groups, "/bills", "/bills?tab=customers&customer=4")?.label).toBe("navCustomers");
    expect(currentLink(groups, "/users", "/users?tab=users")?.label).toBe("navPeople");
    expect(currentLink(groups, "/inventory", "/inventory")?.label).toBe("navGroupStock");
  });
});
