import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Module boundaries, enforced (docs/architecture.md). A module may import only:
 *  - its own files (relative paths),
 *  - a lower module's public entries: `@/modules/x` (server), `@/modules/x/client`, `@/modules/x/schema`.
 * Tables are written only by the module that owns them; upward needs go through domain events.
 */
const DEPS: Record<string, string[]> = {
  platform: [],
  messaging: ["platform"],
  identity: ["platform", "messaging"],
  approvals: ["platform", "identity"],
  parties: ["platform", "identity"],
  catalog: ["platform", "identity", "parties"],
  pricing: ["platform", "identity", "catalog", "parties"],
  bom: ["platform", "identity", "catalog"],
  capture: ["platform", "catalog"],
  finance: ["platform", "identity", "parties"],
  events: ["platform", "finance"],
  payments: ["platform", "identity", "parties", "finance", "messaging"],
  inventory: ["platform", "identity", "catalog", "bom", "events"],
  planning: ["platform", "identity", "catalog", "pricing", "capture"],
  sales: ["platform", "identity", "catalog", "pricing", "inventory", "events", "capture"],
  procurement: ["platform", "identity", "catalog", "parties", "bom", "planning", "inventory", "events", "capture"],
  billing: ["platform", "identity", "catalog", "parties", "pricing", "inventory", "events", "finance", "payments", "messaging"],
  assistant: ["platform", "identity", "catalog", "parties", "pricing", "inventory", "finance", "payments", "billing", "messaging", "procurement"],
  shell: ["platform", "identity", "approvals"],
  insights: ["platform", "identity", "catalog", "pricing", "bom", "inventory", "planning", "sales", "procurement", "parties", "finance", "payments", "billing", "messaging", "shell"],
  onboarding: ["platform", "identity", "parties", "catalog", "pricing", "bom", "finance", "inventory", "planning", "sales", "procurement", "payments", "billing", "messaging", "shell"],
};
const ENTRIES = new Set(["", "client", "schema"]);
const ROOT = path.resolve(__dirname, "../..");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) ? [p] : [];
  });
}
const moduleOf = (file: string) => /modules\/([a-z-]+)\//.exec(path.relative(ROOT, file))?.[1] ?? null;
const sources = [...walk(path.join(ROOT, "modules")), ...walk(path.join(ROOT, "app"))].map((file) => ({ file, rel: path.relative(ROOT, file), own: moduleOf(file), src: readFileSync(file, "utf8") }));
const imports = (src: string) => [...src.matchAll(/(?:import|export)\s[^;]*?from\s+"([^"]+)"|import\(\s*"([^"]+)"\s*\)/g)].map((m) => m[1] ?? m[2]);

describe("architecture", () => {
  it("the module graph has no cycles", () => {
    const state = new Map<string, "visiting" | "done">();
    const visit = (m: string, trail: string[]): void => {
      if (state.get(m) === "done") return;
      expect(state.get(m), `cycle: ${[...trail, m].join(" → ")}`).not.toBe("visiting");
      state.set(m, "visiting");
      for (const d of DEPS[m]) visit(d, [...trail, m]);
      state.set(m, "done");
    };
    for (const m of Object.keys(DEPS)) visit(m, []);
  });

  it("every module folder is declared", () => {
    const folders = readdirSync(path.join(ROOT, "modules")).filter((f) => statSync(path.join(ROOT, "modules", f)).isDirectory());
    expect(folders.filter((f) => !(f in DEPS))).toEqual([]);
  });

  it("modules import only lower modules, through their public entries", () => {
    const bad: string[] = [];
    for (const { rel, own, src } of sources) {
      for (const spec of imports(src)) {
        const m = /^@\/modules\/([a-z-]+)(?:\/(.*))?$/.exec(spec);
        if (spec.startsWith("@/") && !m && own) bad.push(`${rel}: ${spec} (modules may not import app code)`);
        if (!m) continue;
        const [, target, sub = ""] = m;
        if (target === own) {
          bad.push(`${rel}: ${spec} (use a relative import inside a module)`);
          continue;
        }
        if (!ENTRIES.has(sub)) bad.push(`${rel}: ${spec} (deep import — use @/modules/${target}, /client or /schema)`);
        if (own && !DEPS[own].includes(target)) bad.push(`${rel}: ${spec} (${own} may not depend on ${target})`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("relative imports stay inside their module", () => {
    const bad: string[] = [];
    for (const { file, rel, own, src } of sources) {
      if (!own) continue;
      for (const spec of imports(src).filter((s) => s.startsWith("."))) {
        if (moduleOf(path.resolve(path.dirname(file), spec) + "/") !== own) bad.push(`${rel}: ${spec}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("client entries never pull in server-only code", () => {
    const bad = sources.filter((s) => s.rel.endsWith("/client.ts") && /from "@\/modules\/[a-z-]+"/.test(s.src)).map((s) => s.rel);
    expect(bad).toEqual([]);
  });

  it("a module writes only its own tables", () => {
    const bad: string[] = [];
    for (const { rel, own, src } of sources) {
      if (!own) continue;
      const foreign = new Set<string>();
      for (const m of src.matchAll(/import\s+\{([^}]*)\}\s+from\s+"@\/modules\/([a-z-]+)\/schema"/g)) if (m[2] !== own) m[1].split(",").forEach((n) => foreign.add(n.trim()));
      for (const m of src.matchAll(/\.(insert|update|delete)\(\s*([A-Za-z_]+)\s*\)/g)) if (foreign.has(m[2])) bad.push(`${rel}: ${m[1]}(${m[2]})`);
    }
    expect(bad).toEqual([]);
  });

  it("a module reads other modules' data through their public API, never their tables", () => {
    // schema files may reference foreign tables (foreign keys); the reporting read side (insights)
    // and start-up / demo data (onboarding) may read across; everyone else asks the owner.
    const READ_SIDE = new Set(["insights", "onboarding"]);
    const owner = new Map<string, string>();
    for (const { rel, own, src } of sources) if (own && rel.endsWith("/schema.ts")) for (const m of src.matchAll(/pgTable\(\s*"([a-z_]+)"/g)) owner.set(m[1], own);
    const bad: string[] = [];
    for (const { rel, own, src } of sources) {
      if (!own || READ_SIDE.has(own) || rel.endsWith("/schema.ts") || rel.includes("/ui/")) continue;
      for (const m of src.matchAll(/from\s+"@\/modules\/([a-z-]+)\/schema"/g)) if (m[1] !== own && m[1] !== "platform") bad.push(`${rel}: imports ${m[1]}'s tables`);
      for (const q of src.matchAll(/sql`([^`]*)`/g))
        for (const t of q[1].matchAll(/\b(?:from|join)\s+([a-z_]+)/gi)) {
          const o = owner.get(t[1]);
          if (o && o !== own && o !== "platform") bad.push(`${rel}: raw SQL reads ${o}'s ${t[1]}`);
        }
    }
    expect(bad).toEqual([]);
  });

  it("server entries are marked server-only", () => {
    const bad = sources.filter((s) => /modules\/[a-z-]+\/index\.ts$/.test(s.rel) && !s.src.includes('import "server-only"')).map((s) => s.rel);
    expect(bad).toEqual([]);
  });
});
