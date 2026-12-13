/**
 * Compare AI fallback models on your own sheets before choosing one.
 *
 *   npm run ocr:bakeoff -- ./samples
 *
 * ./samples contains photos (jpg/png/webp) and, next to each, a .json answer key with the
 * true quantities by item name, e.g. sheet1.jpg + sheet1.json: {"Laddu": 5000, "Pulihora": 120.5}
 * Uses the keys in .env.local. Models: BAKEOFF_MODELS="openrouter:qwen/qwen3.8-flash,groq:qwen/qwen3.6-27b"
 */
import { readdirSync, readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { DEMO_ITEMS } from "@/modules/onboarding/demo-data";
import { PROVIDERS, aiReadSheet, type ProviderName } from "@/modules/capture/ocr/ai-core";
import type { ItemDTO } from "@/modules/catalog/types";

const dir = process.argv[2];
if (!dir || !existsSync(dir)) {
  console.error("usage: npm run ocr:bakeoff -- <folder with photos + .json answer keys>");
  process.exit(1);
}

const items: ItemDTO[] = DEMO_ITEMS.map((it, i) => ({
  id: i + 1, code: null, name: it.name, nameLocal: it.nameLocal, baseName: it.name, size: null, sizeUnit: null, categoryId: null, unitId: 0,
  unit: it.unit, allowDecimal: it.unit !== "pcs", active: true, sortOrder: i,
  itemType: "finished_good" as const, shelfLifeDays: null, storageId: null, salePrice: null, purchasePrice: null, preferredSupplierId: null, updatedBy: "system", updatedAt: "2026-04-01T00:00:00.000Z",
}));
const byName = new Map(items.map((i) => [i.name.toLowerCase(), i]));
const MIME: Record<string, string> = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };

const defaults = [
  "openrouter:qwen/qwen3.8-flash",
  "openrouter:qwen/qwen3.7-flash",
  "openrouter:qwen/qwen3.7-plus",
  "groq:" + (process.env.GROQ_MODEL || "qwen/qwen3.6-27b"),
];
const candidates = (process.env.BAKEOFF_MODELS?.split(",") ?? defaults).map((s) => {
  const [prov, ...rest] = s.trim().split(":");
  return { prov: prov as ProviderName, model: rest.join(":") };
});

const samples = readdirSync(dir)
  .filter((f) => MIME[path.extname(f).toLowerCase()])
  .map((f) => {
    const keyFile = path.join(dir, f.replace(/\.[^.]+$/, ".json"));
    if (!existsSync(keyFile)) return null;
    const truth = JSON.parse(readFileSync(keyFile, "utf8")) as Record<string, number>;
    const dataUrl = `data:${MIME[path.extname(f).toLowerCase()]};base64,${readFileSync(path.join(dir, f)).toString("base64")}`;
    return { file: f, dataUrl, truth };
  })
  .filter((s): s is NonNullable<typeof s> => !!s);
if (!samples.length) {
  console.error("no photo + .json pairs found");
  process.exit(1);
}

(async () => {
  console.log(`${samples.length} sheets\n`);
  const table: Record<string, string | number>[] = [];
  for (const c of candidates) {
    const base = PROVIDERS[c.prov]?.();
    if (!base) continue;
    if (!base.apiKey) {
      console.log(`skip ${c.prov}:${c.model} (no ${c.prov.toUpperCase()}_API_KEY)`);
      continue;
    }
    let correct = 0, expected = 0, extra = 0, failed = 0, ms = 0;
    for (const s of samples) {
      try {
        const r = await aiReadSheet(s.dataUrl, items, { orgType: "temple", localLanguage: "te" }, { ...base, model: c.model });
        ms += r.ms;
        const got = new Map(r.rows.map((row) => [row.itemId, row.qty]));
        for (const [name, qty] of Object.entries(s.truth)) {
          const it = byName.get(name.toLowerCase());
          expected++;
          if (it && got.get(it.id) === qty) correct++;
          if (it) got.delete(it.id);
        }
        extra += got.size;
      } catch (e) {
        failed++;
        console.log(`  ${c.prov}:${c.model} failed on ${s.file}: ${(e as Error).message.slice(0, 120)}`);
      }
    }
    table.push({
      model: `${c.prov}:${c.model}`,
      "exact qty %": expected ? Math.round((100 * correct) / expected) : 0,
      "invented rows": extra,
      "failed calls": failed,
      "avg sec": samples.length - failed ? +(ms / (samples.length - failed) / 1000).toFixed(1) : "-",
    });
  }
  console.table(table);
})();
