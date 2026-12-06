"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { type ItemDTO, useMasters } from "@/modules/catalog/client";
import { perUnit, requirement } from "../bom-math";
import { errorText, formatNumber, itemNames, msg as lit, send, sentForApproval, useI18n, useJson } from "@/modules/platform/client";
import { RequirePermission, useSession } from "@/modules/identity/client";
import type { BomDTO, BomLineDTO, BomSummaryDTO } from "../types";

/**
 * Bill of materials: pick a product on the left, see/edit its recipe on the right.
 * Active recipes are read-only; "Change recipe" starts a draft copy, "Make active" swaps it in.
 */
/** Fills a sentence that has one non-text part (an input or a bold word): the part goes where {slot} is. */
const SLOT = "\u0001";
const around = (text: string): [string, string] => {
  const [a, b = ""] = text.split(SLOT);
  return [a, b];
};

export function BomScreen() {
  return (
    <RequirePermission permission="bom.view">
      <Bom />
    </RequirePermission>
  );
}

function Bom() {
  const { data } = useMasters();
  const { lang, tr } = useI18n();
  const router = useRouter();
  const sp = useSearchParams();
  const { data: list, reload: loadSummaries } = useJson<{ summaries: BomSummaryDTO[] }>("/api/boms");
  const [q, setQ] = useState("");

  const products = useMemo(() => (data?.items ?? []).filter((i) => i.itemType === "finished_good" && i.active), [data]);
  const selectedId = Number(sp.get("item")) || products[0]?.id;
  const byItem = new Map((list?.summaries ?? []).map((s) => [s.itemId, s]));
  const shown = products.filter((p) => !q || `${p.name} ${p.nameLocal ?? ""}`.toLowerCase().includes(q.toLowerCase()));
  const missing = products.filter((p) => !byItem.get(p.id)?.activeVersion).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-neutral-50">
      <div className="flex min-h-0 flex-1">
        <aside className="flex w-80 shrink-0 flex-col border-r border-neutral-200 bg-white">
          <div className="border-b border-neutral-200 p-3">
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Search products…")} className="w-full rounded border border-neutral-300 px-2 py-1.5 text-sm" />
            {missing > 0 && <p className="mt-2 text-xs text-amber-700">{missing > 1 ? tr("{n} products have no recipe yet", { n: missing }) : tr("1 product has no recipe yet")}</p>}
          </div>
          <ul className="min-h-0 flex-1 overflow-auto" data-testid="bom-products">
            {shown.map((p) => {
              const s = byItem.get(p.id);
              const n = itemNames(p, lang);
              return (
                <li key={p.id}>
                  <button type="button" onClick={() => router.replace(`/bom?item=${p.id}`)} data-testid={`bom-product-${p.name}`}
                    className={`block w-full border-b border-neutral-100 px-4 py-2.5 text-left ${p.id === selectedId ? "bg-orange-50" : "hover:bg-neutral-50"}`}>
                    <div className="font-medium">{n.primary}</div>
                    <div className="mt-0.5 flex items-center gap-2 text-xs">
                      {s?.activeVersion ? (
                        <span className="text-emerald-700">{tr("✓ Recipe v{v} · {n} materials", { v: s.activeVersion, n: s.componentCount })}</span>
                      ) : (
                        <span className="text-amber-700">{s ? tr("No active recipe") : tr("No recipe yet")}</span>
                      )}
                      {s?.hasDraft && <span className="rounded bg-sky-50 px-1.5 text-sky-700">{tr("draft")}</span>}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </aside>
        {data && selectedId ? (
          <BomEditor key={selectedId} product={products.find((p) => p.id === selectedId) ?? data.items.find((i) => i.id === selectedId)!} items={data.items} onChanged={loadSummaries} />
        ) : (
          <div className="flex-1" />
        )}
      </div>
    </div>
  );
}

type Line = { componentId: number; qty: string; wastagePct: string };

function BomEditor({ product, items, onChanged }: { product: ItemDTO; items: ItemDTO[]; onChanged: () => Promise<void> }) {
  const { lang, tr, locale, unitLabel } = useI18n();
  const { can } = useSession();
  const canEdit = can("bom.edit");
  const [versions, setVersions] = useState<BomDTO[] | null>(null);
  const [viewId, setViewId] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async (select?: number) => {
    const r = await fetch(`/api/boms?itemId=${product.id}`);
    if (!r.ok) return;
    const v = (await r.json()).versions as BomDTO[];
    setVersions(v);
    setViewId(select ?? v.find((b) => b.status === "draft")?.id ?? v.find((b) => b.status === "active")?.id ?? v[0]?.id ?? null);
  }, [product.id]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void load();
  }, [load]);

  const bom = versions?.find((b) => b.id === viewId) ?? null;
  const draft = versions?.find((b) => b.status === "draft");
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const name = (it?: ItemDTO) => (it ? itemNames(it, lang).primary : "?");

  async function startDraft(fromBomId?: number) {
    setMsg(null);
    try {
      const { bom: d } = await send<{ bom: BomDTO }>("/api/boms", "POST", { itemId: product.id, fromBomId }, `Start recipe for ${product.name}`);
      await load(d.id);
      await onChanged();
    } catch (e) {
      setMsg({ ok: false, text: tr(errorText(e)) });
    }
  }

  async function retireBom(b: BomDTO) {
    if (!window.confirm(tr("Stop using recipe v{v} for {name}?\n\nIt is kept as an old version. Until you make a new recipe active, production of {name} can't be recorded and it is left out of the purchase plan.", { v: b.version, name: name(product) }))) return;
    try {
      await send(`/api/boms/${b.id}/retire`, "POST", {}, `Stop recipe for ${product.name}`);
      await load(b.id);
      await onChanged();
      setMsg({ ok: true, text: tr("Recipe v{v} is no longer used. {name} has no active recipe now.", { v: b.version, name: name(product) }) });
    } catch (e) {
      setMsg(sentForApproval(e) ? { ok: true, text: tr(e.message) } : { ok: false, text: tr(errorText(e)) });
    }
  }
  async function removeBom(b: BomDTO) {
    if (!window.confirm(tr("Delete recipe v{v} of {name} permanently? This cannot be undone.", { v: b.version, name: name(product) }))) return;
    try {
      await send(`/api/boms/${b.id}`, "DELETE", undefined, `Delete recipe v${b.version} for ${product.name}`);
      await load();
      await onChanged();
      setMsg({ ok: true, text: tr("Recipe v{v} deleted.", { v: b.version }) });
    } catch (e) {
      setMsg(sentForApproval(e) ? { ok: true, text: tr(e.message) } : { ok: false, text: tr(errorText(e)) });
    }
  }

  if (!versions) return <div className="flex-1 animate-pulse" />;
  return (
    <main className="min-w-0 flex-1 overflow-auto p-6">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold" data-testid="bom-title">{name(product)}</h1>
        <span className="text-sm text-neutral-500">{tr("recipe · quantities in each material's own unit")}</span>
        <div className="ml-auto flex items-center gap-1" aria-label={tr("Versions")}>
          {versions.map((v) => (
            <button key={v.id} type="button" onClick={() => setViewId(v.id)} data-testid={`bom-version-${v.version}`}
              className={`rounded-full border px-2.5 py-0.5 text-xs ${v.id === viewId ? "border-neutral-800 bg-neutral-800 text-white" : "border-neutral-300 text-neutral-700"}`}>
              {v.status === "active" ? tr("v{v} · Active", { v: v.version }) : v.status === "draft" ? tr("v{v} · Draft", { v: v.version }) : tr("v{v} · Old", { v: v.version })}
            </button>
          ))}
        </div>
      </div>

      {msg && <p role={msg.ok ? "status" : "alert"} className={`mb-4 rounded px-3 py-2 text-sm ${msg.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{tr(msg.text)}</p>}

      {!bom ? (
        <div className="rounded-lg border border-dashed border-neutral-300 bg-white p-10 text-center">
          <p className="mb-1 text-lg font-medium">{tr("No recipe for {name} yet", { name: name(product) })}</p>
          <p className="mb-4 text-sm text-neutral-600">{tr("List the raw and packing materials needed to make one batch. The app then works out how much each piece uses.")}</p>
          {canEdit && (
            <button type="button" onClick={() => void startDraft()} className="rounded bg-brand px-4 py-2 text-sm font-semibold text-white" data-testid="bom-start">
              {tr("+ Create recipe")}
            </button>
          )}
        </div>
      ) : bom.status === "draft" && canEdit ? (
        <DraftEditor key={bom.id} bom={bom} product={product} items={items} onSaved={async (id, text) => { await load(id); await onChanged(); setMsg({ ok: true, text }); }} onError={(t) => setMsg({ ok: false, text: t })} />
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
            <span className="rounded bg-neutral-100 px-2 py-1">
              {(() => {
                const [a, b] = around(tr("One batch makes {qty} {unit}", { qty: SLOT, unit: unitLabel(product.unit) }));
                return <>{a}<b className="tabular">{formatNumber(bom.outputQty)}</b>{b}</>;
              })()}
            </span>
            {bom.status === "active" && bom.activatedAt && (
              <span className="text-neutral-500">{tr("Active since {date} ({by})", { date: new Date(bom.activatedAt).toLocaleDateString(locale), by: bom.activatedBy ?? "" })}</span>
            )}
            {bom.status === "archived" && <span className="text-neutral-500">{tr("Old version — not used any more, kept for history")}</span>}
            <span className="text-neutral-500" data-testid="bom-runs">
              · {bom.productionRuns === 0 ? tr("not used in production yet") : bom.productionRuns === 1 ? tr("used in 1 production run") : tr("used in {n} production runs", { n: bom.productionRuns })}
            </span>
            {canEdit && (
              <span className="ml-auto">
                {draft ? (
                  <button type="button" onClick={() => setViewId(draft.id)} className="rounded border border-sky-300 bg-sky-50 px-3 py-1.5 text-sky-800">{tr("Open draft v{v}", { v: draft.version })}</button>
                ) : (
                  <button type="button" onClick={() => void startDraft(bom.id)} className="rounded bg-brand px-3 py-1.5 font-semibold text-white" data-testid="bom-change">
                    ✎ {bom.status === "active" ? tr("Change recipe") : tr("Start a new version from this")}
                  </button>
                )}
              </span>
            )}
          </div>
          <LinesTable lines={bom.lines.map((l) => ({ componentId: l.componentId, qty: String(l.qty), wastagePct: String(l.wastagePct) }))} byId={byId} product={product} outputQty={bom.outputQty} />
          <Calculator lines={bom.lines} outputQty={bom.outputQty} product={product} byId={byId} />
          {canEdit && (
            <div className="mt-8 flex max-w-4xl flex-wrap items-center gap-4 border-t border-neutral-200 pt-4 text-sm" data-testid="bom-danger">
              {bom.status === "active" && (
                <button type="button" onClick={() => void retireBom(bom)} className="rounded border border-neutral-300 bg-white px-3 py-1.5 text-neutral-700 hover:bg-neutral-50" data-testid="bom-retire">
                  {tr("Stop using this recipe")}
                </button>
              )}
              {bom.productionRuns === 0 ? (
                <button type="button" onClick={() => void removeBom(bom)} className="text-red-600 hover:underline" data-testid="bom-delete">
                  {tr("Delete this version permanently")}
                </button>
              ) : (
                <span className="text-xs text-neutral-500">{bom.status === "active" ? tr("Can't be deleted: production records use it. Change it or stop using it instead.") : tr("Can't be deleted: production records use it.")}</span>
              )}
            </div>
          )}
        </>
      )}
    </main>
  );
}

function LinesTable({ lines, byId, product, outputQty, edit }: {
  lines: Line[];
  byId: Map<number, ItemDTO>;
  product: ItemDTO;
  outputQty: number;
  edit?: { set: (i: number, l: Line) => void; remove: (i: number) => void };
}) {
  const { lang, tr, unitLabel } = useI18n();
  const groups: { title: string; type: string }[] = [
    { title: lit("Raw materials"), type: "raw_material" },
    { title: lit("Packing materials"), type: "packing_material" },
  ];
  const th = "border-b border-neutral-200 px-3 py-2 text-left";
  const td = "border-b border-neutral-100 px-3 py-1.5";
  return (
    <table className="mb-6 w-full max-w-4xl border-separate border-spacing-0 rounded-lg bg-white text-sm shadow-sm" data-testid="bom-lines">
      <thead className="text-xs uppercase tracking-wide text-neutral-600">
        <tr>
          <th className={th}>{tr("Material")}</th>
          <th className={`${th} w-40 text-right`}>{tr("Per batch")}</th>
          <th className={`${th} w-28 text-right`}>{tr("Wastage %")}</th>
          <th className={`${th} w-44 text-right`}>{tr("For 1 {unit}", { unit: unitLabel(product.unit) })}</th>
          {edit && <th className={`${th} w-10`} />}
        </tr>
      </thead>
      {groups.map((g) => {
        const rows = lines.map((l, i) => ({ l, i })).filter(({ l }) => byId.get(l.componentId)?.itemType === g.type);
        if (!rows.length) return null;
        return (
          <tbody key={g.type}>
            <tr>
              <td colSpan={edit ? 5 : 4} className="bg-neutral-50 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">{tr(g.title)}</td>
            </tr>
            {rows.map(({ l, i }) => {
              const it = byId.get(l.componentId)!;
              const per = perUnit({ qty: Number(l.qty) || 0, wastagePct: Number(l.wastagePct) || 0 }, outputQty);
              return (
                <tr key={l.componentId} data-testid={`bom-line-${it.name}`}>
                  <td className={td}>
                    <span className="font-medium">{itemNames(it, lang).primary}</span>
                    {!it.active && <span className="ml-2 rounded bg-red-50 px-1.5 text-xs text-red-700">{tr("inactive")}</span>}
                  </td>
                  <td className={`${td} text-right`}>
                    {edit ? (
                      <span className="inline-flex items-center gap-1">
                        <input value={l.qty} onChange={(e) => edit.set(i, { ...l, qty: e.target.value.replace(/[^0-9.]/g, "") })} inputMode="decimal"
                          className="tabular w-24 rounded border border-neutral-300 px-2 py-1 text-right" aria-label={tr("Quantity of {name}", { name: itemNames(it, lang).primary })} />
                        <span className="w-8 text-left text-xs text-neutral-500">{unitLabel(it.unit)}</span>
                      </span>
                    ) : (
                      <span className="tabular">{formatNumber(Number(l.qty))} <span className="text-xs text-neutral-500">{unitLabel(it.unit)}</span></span>
                    )}
                  </td>
                  <td className={`${td} text-right`}>
                    {edit ? (
                      <input value={l.wastagePct} onChange={(e) => edit.set(i, { ...l, wastagePct: e.target.value.replace(/[^0-9.]/g, "") })} inputMode="decimal"
                        className="tabular w-16 rounded border border-neutral-300 px-2 py-1 text-right" aria-label={tr("Wastage of {name}", { name: itemNames(it, lang).primary })} />
                    ) : (
                      <span className="tabular">{Number(l.wastagePct) ? `${formatNumber(Number(l.wastagePct), 2)}%` : "—"}</span>
                    )}
                  </td>
                  <td className={`${td} tabular text-right text-neutral-700`}>
                    {formatNumber(per)} <span className="text-xs text-neutral-500">{unitLabel(it.unit)}</span>
                  </td>
                  {edit && (
                    <td className={td}>
                      <button type="button" onClick={() => edit.remove(i)} aria-label={tr("Remove {name}", { name: itemNames(it, lang).primary })} className="rounded px-2 text-neutral-400 hover:bg-red-50 hover:text-red-600">✕</button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        );
      })}
      {lines.length === 0 && (
        <tbody>
          <tr>
            <td colSpan={5} className="px-3 py-6 text-center text-neutral-500">{tr("No materials yet — add the first one below.")}</td>
          </tr>
        </tbody>
      )}
    </table>
  );
}

function DraftEditor({ bom, product, items, onSaved, onError }: {
  bom: BomDTO;
  product: ItemDTO;
  items: ItemDTO[];
  onSaved: (selectId: number | undefined, text: string) => Promise<void>;
  onError: (text: string) => void;
}) {
  const { lang, tr, unitLabel } = useI18n();
  const storageKey = `tp.bomdraft.${bom.id}`;
  const fromServer = { outputQty: String(bom.outputQty), lines: bom.lines.map((l) => ({ componentId: l.componentId, qty: String(l.qty), wastagePct: String(l.wastagePct) })) };
  const [state, setState] = useState<{ outputQty: string; lines: Line[] }>(() => {
    // unsaved edits survive a power cut
    try {
      const raw = typeof window !== "undefined" ? localStorage.getItem(storageKey) : null;
      return raw ? JSON.parse(raw) : fromServer;
    } catch {
      return fromServer;
    }
  });
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState("");
  const dirty = JSON.stringify(state) !== JSON.stringify(fromServer);
  useEffect(() => {
    if (dirty) localStorage.setItem(storageKey, JSON.stringify(state));
    else localStorage.removeItem(storageKey);
  }, [dirty, state, storageKey]);

  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const used = new Set(state.lines.map((l) => l.componentId));
  const choices = (type: string) => items.filter((i) => i.itemType === type && i.active && !used.has(i.id));
  const outputQty = Number(state.outputQty) || 0;

  function validate(): string | null {
    if (!(outputQty > 0)) return tr("Enter how much one batch makes (more than 0)");
    for (const l of state.lines) {
      const it = byId.get(l.componentId);
      if (!(Number(l.qty) > 0)) return tr("Enter a quantity for {name}", { name: it ? itemNames(it, lang).primary : "?" });
      if (Number(l.wastagePct) >= 100) return tr("Wastage for {name} must be under 100%", { name: it ? itemNames(it, lang).primary : "?" });
    }
    return null;
  }

  async function save(): Promise<boolean> {
    const problem = validate();
    if (problem) {
      onError(problem);
      return false;
    }
    const lines: Omit<BomLineDTO, "notes">[] = state.lines.map((l) => ({ componentId: l.componentId, qty: Number(l.qty), wastagePct: Number(l.wastagePct) || 0 }));
    await send(`/api/boms/${bom.id}`, "PUT", { outputQty, lines }, `Save recipe draft for ${product.name}`);
    localStorage.removeItem(storageKey);
    return true;
  }

  async function run(action: "save" | "activate" | "discard") {
    setBusy(true);
    try {
      if (action === "discard") {
        if (!window.confirm(tr("Throw away this draft? The active recipe stays as it is."))) return;
        await send(`/api/boms/${bom.id}`, "DELETE", undefined, `Discard recipe draft for ${product.name}`);
        localStorage.removeItem(storageKey);
        await onSaved(undefined, tr("Draft discarded."));
        return;
      }
      if (!(await save())) return;
      if (action === "activate") {
        if (!window.confirm(tr("Make this recipe (v{v}) the one used for {name} from now on? The current one is kept as an old version.", { v: bom.version, name: itemNames(product, lang).primary }))) {
          await onSaved(bom.id, tr("Draft saved."));
          return;
        }
        await send(`/api/boms/${bom.id}/activate`, "POST", {}, `Activate recipe for ${product.name}`);
        await onSaved(bom.id, tr("Recipe v{v} is now active.", { v: bom.version }));
      } else await onSaved(bom.id, tr("Draft saved."));
    } catch (e) {
      // the draft is saved; it becomes the recipe once the Executive Officer approves
      if (sentForApproval(e)) await onSaved(bom.id, tr(e.message));
      else onError(tr(errorText(e)));
    } finally {
      setBusy(false);
    }
  }

  const [before, after] = around(tr("One batch makes {qty} {unit} of {name}", { qty: SLOT, unit: unitLabel(product.unit), name: itemNames(product, lang).primary }));
  const raw = choices("raw_material");
  const pack = choices("packing_material");
  return (
    <div data-testid="bom-draft">
      <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-sky-200 bg-sky-50 px-4 py-2 text-sm text-sky-900">
        {(() => {
          const [a, b] = around(tr("✎ Draft v{v} — changes are not used until you press {button}.", { v: bom.version, button: SLOT }));
          return <span>{a}<b>{tr("Make active")}</b>{b}</span>;
        })()}
        {dirty && <span className="rounded bg-amber-100 px-2 text-amber-900">{tr("unsaved changes (kept on this computer)")}</span>}
      </div>
      <label className="mb-4 flex items-center gap-2 text-sm">
        {before}
        <input value={state.outputQty} onChange={(e) => setState({ ...state, outputQty: e.target.value.replace(/[^0-9.]/g, "") })} inputMode="decimal"
          className="tabular w-24 rounded border border-neutral-300 px-2 py-1 text-right" aria-label={tr("Batch size")} data-testid="bom-batch" />
        {after}
      </label>
      <LinesTable lines={state.lines} byId={byId} product={product} outputQty={outputQty}
        edit={{
          set: (i, l) => setState((s) => ({ ...s, lines: s.lines.map((x, k) => (k === i ? l : x)) })),
          remove: (i) => setState((s) => ({ ...s, lines: s.lines.filter((_, k) => k !== i) })),
        }} />
      <div className="mb-6 flex max-w-4xl items-center gap-2">
        <select value={adding} onChange={(e) => {
            const id = Number(e.target.value);
            if (id) setState((s) => ({ ...s, lines: [...s.lines, { componentId: id, qty: "", wastagePct: "0" }] }));
            setAdding("");
          }}
          className="flex-1 rounded border border-neutral-300 px-2 py-2 text-sm" aria-label={tr("Add material")} data-testid="bom-add">
          <option value="">{tr("+ Add a material…")}</option>
          {raw.length > 0 && (
            <optgroup label={tr("Raw materials")}>
              {raw.map((i) => <option key={i.id} value={i.id}>{itemNames(i, lang).primary} ({unitLabel(i.unit)})</option>)}
            </optgroup>
          )}
          {pack.length > 0 && (
            <optgroup label={tr("Packing materials")}>
              {pack.map((i) => <option key={i.id} value={i.id}>{itemNames(i, lang).primary} ({unitLabel(i.unit)})</option>)}
            </optgroup>
          )}
        </select>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => void run("activate")} className="rounded bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" data-testid="bom-activate">
          ✓ {tr("Make active")}
        </button>
        <button type="button" disabled={busy} onClick={() => void run("save")} className="rounded border border-neutral-300 bg-white px-4 py-2 text-sm" data-testid="bom-save">
          {tr("Save draft")}
        </button>
        <button type="button" disabled={busy} onClick={() => void run("discard")} className="ml-auto text-sm text-red-600 hover:underline">
          {tr("Discard draft")}
        </button>
      </div>
    </div>
  );
}

/** "How much do I need to make N?" — the everyday question, answered on the spot. */
function Calculator({ lines, outputQty, product, byId }: { lines: BomLineDTO[]; outputQty: number; product: ItemDTO; byId: Map<number, ItemDTO> }) {
  const { lang, tr, unitLabel } = useI18n();
  const [planned, setPlanned] = useState(String(outputQty));
  const need = requirement(lines, outputQty, Number(planned) || 0);
  if (!lines.length) return null;
  const [before, after] = around(tr("To make {qty} {unit} of {name} you need:", { qty: SLOT, unit: unitLabel(product.unit), name: itemNames(product, lang).primary }));
  return (
    <section className="max-w-4xl rounded-lg border border-neutral-200 bg-white p-4" data-testid="bom-calculator">
      <label className="mb-3 flex items-center gap-2 text-sm font-medium">
        {before}
        <input value={planned} onChange={(e) => setPlanned(e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" className="tabular w-28 rounded border border-neutral-300 px-2 py-1 text-right" aria-label={tr("Quantity to make")} />
        {after}
      </label>
      <ul className="grid grid-cols-2 gap-x-8 gap-y-1 text-sm">
        {need.map((n) => {
          const it = byId.get(n.componentId)!;
          return (
            <li key={n.componentId} className="flex justify-between border-b border-dotted border-neutral-200 py-0.5">
              <span>{itemNames(it, lang).primary}</span>
              <span className="tabular font-medium">{formatNumber(n.qty, 3)} {unitLabel(it.unit)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
