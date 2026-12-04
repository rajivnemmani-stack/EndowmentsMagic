# Projections ERP (first customer: temples / Endowments Dept.)

A small, configurable ERP. Each **organization** (temple, shop, restaurant, factory…) has its own items, units, categories, wording, branding and second language. The first module is **monthly sales projections**: the EO / manager either **photographs the paper sheet** or **types it in**; the grid autosaves and is submitted (locked) once checked.

Screens: `/projections` (monthly entry) · `/items` (item master, units, categories) · `/settings` (organization, business type, language, branding, wording).

## Run it

```bash
npm install
npm run dev            # http://localhost:3000  → /projections
```

No database setup needed in development: an embedded Postgres (PGlite) is created in `./.data/db` and seeded with a demo temple and 10 items. For a real deployment set `DATABASE_URL` (Supabase / any Postgres) in `.env.local`; migrations run automatically.

## How the paper gets in

1. **Printed form (default, no AI, free, offline).** "Print blank form" makes an A4 sheet per month with active items pre-printed in master order (local language + English), a QR code, four black corner squares and **one plain box per quantity**. When the EO drops a photo, the browser:
   QR → finds the corners (or, if the printer dropped them, uses the QR alone) → snaps onto each printed box → splits the handwriting into digits / decimal point → reads them with a 26 KB digit model (MNIST CNN, run in plain TypeScript) → fills the grid in paper order.
   Uncertain digits are highlighted amber; **Submit stays disabled until every amber row is confirmed (✓) or edited.**
2. **AI fallback (only for free-form sheets without the QR code).** "Read with AI" sends the photo to a vision model via OpenRouter or Groq. Every AI row is marked for review.

### Where to paste API keys

`.env.local` in this folder (already created, git-ignored):

```
OPENROUTER_API_KEY=sk-or-...
GROQ_API_KEY=gsk_...        # optional
OCR_PROVIDER=openrouter     # or groq
```

Restart `npm run dev` after editing. Keys never reach the browser.

### Choosing the AI model on your own sheets

Put photos + answer keys in a folder (`sheet1.jpg` + `sheet1.json` → `{"Laddu": 5000, "Pulihora": 120.5}`) and run:

```bash
npm run ocr:bakeoff -- ./samples
```

It compares `qwen/qwen3.8-flash`, `qwen/qwen3.7-flash`, `qwen/qwen3.7-plus` (OpenRouter) and the Groq model on exact-quantity accuracy, invented rows and speed. Override with `BAKEOFF_MODELS="openrouter:qwen/...,groq:..."`.

## Rules enforced (browser **and** server)

- Quantity: > 0, ≤ 10,000, max 2 decimals; whole numbers only when the item's unit doesn't allow decimals.
- One row per item per month, **latest value wins**: typing an item again jumps to its row; a photo updates rows in place, and if it changes a typed value the row shows "was …" and must be confirmed.
- Totals are per unit — never summed across units.
- Master data used by any sheet is **deactivated, not deleted** (past months keep it). A unit can't lose "decimals" once decimal quantities exist.
- Submitted sheets are read-only. The uploaded photo is kept with the sheet (`./.data/uploads` in dev).

## Code map

| Path | What |
| --- | --- |
| `components/ProjectionScreen.tsx` | Screen state, autosave (debounced, retries), undo, OCR import merge |
| `components/ProjectionGrid.tsx`, `ItemCombobox.tsx` | Excel-like grid with entry row + inline edit |
| `components/SourcePanel.tsx` | Photo drop / zoom / read buttons |
| `app/forms/[period]/page.tsx` | Printable form |
| `lib/form-layout.ts` | Form geometry shared by printer **and** reader — bump `FORM_VERSION` if changed |
| `lib/ocr/form-reader.ts` | Corner detection, homography, digit boxes, quantity assembly |
| `lib/ocr/digit-model.ts`, `onnx-lite.ts` | Digit CNN in TS (verified equal to onnxruntime) |
| `lib/ocr/ai-core.ts` | OpenRouter/Groq fallback + fuzzy item matching |
| `components/masters/*` , `lib/masters.ts` | Item master, units, categories, organization settings (UI + validated server logic) |
| `db/schema.ts` | `organizations`, `units`, `item_categories`, `items`, `projection_sheets`, `projection_lines` |
| `db/seed-data.ts` | Business-type presets (units/categories a new org starts with) + demo temple |

Future modules (actuals, rates/₹ value, approvals, forecasts) add tables keyed on `(org_id, item_id, period)`; nothing here needs to change.

## Tests

```bash
npm test               # unit: qty rules, totals, form geometry, digit model ≡ onnxruntime, corner detection
npm run test:e2e       # browser: manual entry, tilted & upside-down photo reading, review → submit lock
```

## Known limits / next steps

- No login yet — all edits are attributed to "EO" of `ORG_ID` (one org per deployment). Add auth + users/roles before multi-tenant rollout.
- UI chrome is translated for English and Telugu; other second languages (hi/ta/kn/…) already work for item names, but need a dictionary in `lib/i18n.tsx`.
- The digit model is MNIST-trained; the end-to-end test uses a handwriting-style font. **Validate on ~20 real filled forms** and adjust `DIGIT_CONFIDENCE_MIN` (`lib/ocr/form-reader.ts`) if needed.
- Telugu UI strings should be reviewed by a native speaker from the department.
- Logo/banner are URLs for now (upload to come). No audit log of edits yet (planned: append-only `projection_line_events`).
