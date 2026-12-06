import { describe, expect, it } from "vitest";
import { ALL_MODULE_KEYS, MODULE_INFO, moduleAccess, PLANS } from "@/modules/identity/plans";

describe("modules in plain words (platform console)", () => {
  it("explains every module exactly once", () => {
    expect(MODULE_INFO.map((m) => m.key).sort()).toEqual([...ALL_MODULE_KEYS].sort());
  });

  it("says which modules a plan includes; everything can be switched on while the platform is free", () => {
    expect(moduleAccess("trade", "billing")).toEqual({ included: true, allowed: true, reason: null });
    expect(moduleAccess("trade", "projections").included).toBe(false);
    expect(moduleAccess("trade", "admin").included).toBe(true);
    for (const plan of Object.keys(PLANS)) for (const key of ALL_MODULE_KEYS) expect(moduleAccess(plan, key).allowed).toBe(true);
  });
});
