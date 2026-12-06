import { describe, expect, it } from "vitest";
import { permissionsFor, planModules } from "@/modules/identity/plans";
import { activeGroup, homeFor, visibleMenu } from "@/modules/shell/ui/menu";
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
});
