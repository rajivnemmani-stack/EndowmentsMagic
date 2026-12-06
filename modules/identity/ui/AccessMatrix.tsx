"use client";
import { useMemo, useState } from "react";
import { errorText, fillNodes, msg, send, useI18n } from "@/modules/platform/client";
import { type AccessLevel, hasViewLevel, moduleLevel, MODULES, PERMISSIONS, withModuleLevel } from "../permissions";
import type { RoleDTO } from "../types";

const LEVELS: { key: Exclude<AccessLevel, "custom">; label: string }[] = [
  { key: "none", label: msg("No access") },
  { key: "view", label: msg("View only") },
  { key: "full", label: msg("Full access") },
];
const CELL: Record<AccessLevel, string> = {
  none: "bg-neutral-50 text-neutral-500",
  view: "bg-sky-50 text-sky-900",
  full: "bg-emerald-50 text-emerald-900",
  custom: "bg-amber-50 text-amber-900",
};

/**
 * Access by module: rows are modules, columns are user groups (roles). Pick a level per cell, or
 * tick several groups and set a module for all of them at once. Nothing is saved until "Save".
 * Fine-grained switches stay in the Roles tab (shown here as "Custom").
 */
export function AccessMatrix({ roles, onSaved }: { roles: RoleDTO[]; onSaved: (roles: RoleDTO[]) => void }) {
  const { tr, lang } = useI18n();
  const [perms, setPerms] = useState<Map<number, string[]>>(() => new Map(roles.map((r) => [r.id, r.permissions])));
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [bulk, setBulk] = useState({ module: MODULES[0], level: "view" as Exclude<AccessLevel, "custom"> });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const editable = roles.filter((r) => r.code !== "admin");
  const changed = useMemo(
    () => editable.filter((r) => [...(perms.get(r.id) ?? [])].sort().join() !== [...r.permissions].sort().join()),
    [editable, perms],
  );

  const set = (roleIds: number[], m: string, level: Exclude<AccessLevel, "custom">) =>
    setPerms((cur) => {
      const next = new Map(cur);
      for (const id of roleIds) next.set(id, withModuleLevel(next.get(id) ?? [], m, level));
      return next;
    });
  const toggle = (id: number) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      let latest: RoleDTO[] = roles;
      for (const r of changed) {
        ({ roles: latest } = await send<{ roles: RoleDTO[] }>(`/api/roles/${r.id}`, "PUT", { name: r.name, description: r.description, permissions: perms.get(r.id) }, `Access for ${r.name}`));
      }
      onSaved(latest);
      setPerms(new Map(latest.map((r) => [r.id, r.permissions])));
      setMsg({
        ok: true,
        text: changed.length === 1
          ? tr("Saved 1 group. People get the new access the next time a screen loads.")
          : tr("Saved {n} groups. People get the new access the next time a screen loads.", { n: changed.length }),
      });
    } catch (e) {
      setMsg({ ok: false, text: tr(errorText(e)) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-auto bg-white p-6" data-testid="access-matrix">
      <p className="max-w-3xl text-sm text-neutral-600">
        {fillNodes(
          tr("Give each user group access to whole modules. {view} lets them see the module; {full} also lets them make changes (master changes and corrections still go to the Executive Officer for approval). Tick groups at the top to change several at once."),
          { view: <b>{tr("View only")}</b>, full: <b>{tr("Full access")}</b> },
        )}
      </p>

      <div className="flex flex-wrap items-end gap-2 rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-sm">
        <span className="font-semibold">{selected.size === 1 ? tr("For the 1 ticked group:") : selected.size ? tr("For the {n} ticked groups:", { n: selected.size }) : tr("Tick groups above, then set a module for all of them:")}</span>
        <select value={bulk.module} onChange={(e) => setBulk({ ...bulk, module: e.target.value })} aria-label={tr("Module")} className="rounded border border-neutral-300 px-2 py-1">
          {MODULES.map((m) => <option key={m} value={m}>{tr(m)}</option>)}
        </select>
        <select value={bulk.level} onChange={(e) => setBulk({ ...bulk, level: e.target.value as typeof bulk.level })} aria-label={tr("Access")} className="rounded border border-neutral-300 px-2 py-1">
          {LEVELS.filter((l) => l.key !== "view" || hasViewLevel(bulk.module)).map((l) => <option key={l.key} value={l.key}>{tr(l.label)}</option>)}
        </select>
        <button type="button" disabled={!selected.size} onClick={() => set([...selected], bulk.module, bulk.level)} data-testid="access-apply"
          className="rounded bg-neutral-900 px-3 py-1 font-semibold text-white disabled:opacity-40">{tr("Apply")}</button>
      </div>

      <table className="border-separate border-spacing-0 text-sm">
        <thead>
          <tr>
            <th className="sticky left-0 bg-white px-3 py-2 text-left text-xs uppercase tracking-wide text-neutral-500">{tr("Module")}</th>
            {roles.map((r) => (
              <th key={r.id} className="min-w-36 px-2 py-2 text-left align-bottom">
                <label className="flex items-start gap-1.5">
                  <input type="checkbox" disabled={r.code === "admin"} checked={selected.has(r.id)} onChange={() => toggle(r.id)} className="mt-1" data-testid={`access-pick-${r.code}`} />
                  <span>
                    <span className="block font-semibold">{tr(r.name)}</span>
                    <span className="block text-xs font-normal text-neutral-500">{r.userCount === 1 ? tr("1 user") : tr("{n} users", { n: r.userCount })}{r.code === "admin" ? ` · ${tr("always full")}` : ""}</span>
                  </span>
                </label>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {MODULES.map((m) => (
            <tr key={m}>
              <th scope="row" className="sticky left-0 border-t border-neutral-100 bg-white px-3 py-1.5 text-left font-medium" title={PERMISSIONS.filter((p) => p.module === m).map((p) => `• ${lang === "te" ? p.te : p.en}`).join("\n")}>{tr(m)}</th>
              {roles.map((r) => {
                const level = moduleLevel(perms.get(r.id) ?? [], m);
                const dirty = level !== moduleLevel(r.permissions, m);
                return (
                  <td key={r.id} className="border-t border-neutral-100 px-2 py-1.5">
                    <select value={level} disabled={r.code === "admin"} aria-label={tr("{module} for {role}", { module: tr(m), role: tr(r.name) })} data-testid={`access-${r.code}-${m}`}
                      onChange={(e) => set([r.id], m, e.target.value as Exclude<AccessLevel, "custom">)}
                      className={`w-full rounded border px-1.5 py-1 text-xs ${CELL[level]} ${dirty ? "border-brand ring-1 ring-brand" : "border-neutral-200"}`}>
                      {level === "custom" && <option value="custom" disabled>{tr("Custom (see Roles)")}</option>}
                      {LEVELS.filter((l) => l.key !== "view" || hasViewLevel(m)).map((l) => <option key={l.key} value={l.key}>{tr(l.label)}</option>)}
                    </select>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      {msg && <p role={msg.ok ? "status" : "alert"} className={`max-w-2xl rounded px-3 py-2 text-sm ${msg.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{msg.text}</p>}
      <div className="flex items-center gap-3">
        <button type="button" disabled={!changed.length || busy} onClick={() => void save()} data-testid="access-save"
          className="rounded bg-brand px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-40">
          {tr("Save")}{changed.length === 1 ? ` (${tr("1 group changed")})` : changed.length ? ` (${tr("{n} groups changed", { n: changed.length })})` : ""}
        </button>
        {changed.length > 0 && (
          <button type="button" onClick={() => setPerms(new Map(roles.map((r) => [r.id, r.permissions])))} className="text-sm text-neutral-600 hover:underline">{tr("Undo changes")}</button>
        )}
      </div>
    </div>
  );
}
