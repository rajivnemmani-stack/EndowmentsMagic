import { describe, expect, it } from "vitest";
import { hasViewLevel, moduleLevel, withModuleLevel } from "@/modules/identity/permissions";

describe("module-wise access", () => {
  it("reads a role's level per module", () => {
    expect(moduleLevel([], "Payments")).toBe("none");
    expect(moduleLevel(["payments.view"], "Payments")).toBe("view");
    expect(moduleLevel(["payments.view", "payments.edit"], "Payments")).toBe("full");
    expect(moduleLevel(["accounts.view", "accounts.post"], "Accounts")).toBe("custom");
  });
  it("sets one module without touching the others", () => {
    const start = ["sales.view", "payments.view"];
    expect(withModuleLevel(start, "Payments", "full").sort()).toEqual(["payments.edit", "payments.view", "sales.view"]);
    expect(withModuleLevel(start, "Payments", "none")).toEqual(["sales.view"]);
    expect(withModuleLevel(["accounts.view", "accounts.post", "accounts.close"], "Accounts", "view")).toEqual(["accounts.view"]);
  });
  it("knows which modules have a view-only level", () => {
    expect(hasViewLevel("Payments")).toBe(true);
    expect(hasViewLevel("Administration")).toBe(false);
  });
});
