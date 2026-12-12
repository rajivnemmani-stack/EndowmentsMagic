"use client";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { MODULE_INFO, moduleAccess, PLANS, planModules, useSession } from "@/modules/identity/client";
import { errorText, formatDay, msg, send, sendNow, useI18n, useJson } from "@/modules/platform/client";
import type { BusinessDTO } from "../types";

const BUSINESS_TYPES = [
  ["retail", msg("Shop or trader")],
  ["temple", msg("Temple")],
  ["restaurant", msg("Restaurant")],
  ["manufacturing", msg("Manufacturing")],
  ["other", msg("Other")],
] as const;
const people = (tr: (s: string, v?: Record<string, number>) => string, n: number) => (n === 1 ? tr("1 person") : tr("{n} people", { n }));
const PLAN_DEFAULT_TYPE: Record<string, string> = { temple: "temple", trade: "retail" };

/**
 * The platform console (platform operators only; the API checks it too): every business on the
 * platform, a new business with its owner, its modules on or off, suspend / reactivate, and
 * opening a business to help its owner.
 */
export function PlatformScreen() {
  const { me, loading } = useSession();
  const { tr } = useI18n();
  if (loading || !me) return <div className="flex-1 bg-neutral-50" />;
  if (!me.isPlatformAdmin)
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center" data-testid="no-access">
        <p className="text-lg font-semibold">{tr("You don't have access to this screen")}</p>
        <p className="text-sm text-neutral-600">{tr("Only the platform team can manage businesses.")}</p>
        <Link href="/" className="text-sm text-brand hover:underline">{tr("Go to home")}</Link>
      </div>
    );
  return <Console />;
}

function Console() {
  const { tr, locale } = useI18n();
  const { data, error, reload } = useJson<{ businesses: BusinessDTO[] }>("/api/platform/businesses");
  const [open, setOpen] = useState<number | "new" | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const list = data?.businesses ?? null;
  const current = typeof open === "number" ? list?.find((b) => b.id === open) : undefined;

  return (
    <div className="flex min-h-0 flex-1">
      <section className="min-h-0 min-w-0 flex-1 overflow-auto">
        <div className="mx-auto max-w-5xl space-y-4 p-3 sm:p-6">
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1 basis-72">
              <h1 className="text-lg font-semibold">{tr("Businesses on the platform")}</h1>
              <p className="mt-1 text-sm text-neutral-600">{tr("Each business is one customer. Its people only ever see their own business. Using the platform is free today; plans will become paid later.")}</p>
            </div>
            <button type="button" onClick={() => { setOpen("new"); setDone(null); }} data-testid="biz-new"
              className="shrink-0 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white">{tr("+ New business")}</button>
          </div>
          {error && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{tr(error)}</p>}
          {done && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900" data-testid="biz-done">{done}</p>}
          {!list ? (
            <div className="h-40 animate-pulse rounded-xl bg-neutral-100" />
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2" data-testid="biz-list">
              {list.map((b) => (
                <li key={b.id}>
                  <button type="button" onClick={() => setOpen(b.id)} data-testid={`biz-${b.name}`}
                    className={`block h-full w-full rounded-xl border bg-white p-4 text-left hover:border-orange-300 ${open === b.id ? "border-brand ring-2 ring-orange-100" : "border-neutral-200"}`}>
                    <span className="flex items-start gap-2">
                      <span className="min-w-0 flex-1 truncate font-semibold">{b.name}</span>
                      <StatusBadge status={b.status} />
                    </span>
                    <span className="mt-1 block text-sm text-neutral-600">{tr(PLANS[b.plan]?.name ?? b.plan)} · {tr("{n} of {total} modules on", { n: b.modules.length, total: MODULE_INFO.length })}</span>
                    <span className="mt-2 block truncate text-xs text-neutral-500">
                      {b.owners.length ? tr("Owner: {names}", { names: b.owners.map((o) => o.displayName).join(", ") }) : tr("No owner yet")}
                    </span>
                    <span className="block text-xs text-neutral-500">
                      {tr(b.entities.length === 1 ? "1 entity" : "{n} entities", { n: b.entities.length })} · {people(tr, b.entities.reduce((s, e) => s + e.people, 0))} · {tr("since {date}", { date: formatDay(b.createdAt.slice(0, 10), locale) })}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
      {open === "new" && (
        <Panel title={tr("New business")} onClose={() => setOpen(null)}>
          <NewBusiness onCreated={async (id, text) => { await reload(); setDone(text); setOpen(id); }} />
        </Panel>
      )}
      {current && (
        <Panel title={current.name} onClose={() => setOpen(null)}>
          <BusinessDetail key={current.id} b={current} reload={reload} />
        </Panel>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: BusinessDTO["status"] }) {
  const { tr } = useI18n();
  return status === "active" ? (
    <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800">{tr("Active")}</span>
  ) : (
    <span className="shrink-0 rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700" data-testid="biz-suspended">{tr("Suspended")}</span>
  );
}

/** A side panel on wide screens, the whole screen on a phone. */
function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { tr } = useI18n();
  return (
    <aside className="fixed inset-0 z-40 flex flex-col bg-white md:static md:z-auto md:w-[30rem] md:shrink-0 md:border-l md:border-neutral-200" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <header className="flex items-center gap-3 border-b border-neutral-200 px-4 py-3">
        <h2 className="min-w-0 flex-1 truncate font-semibold">{title}</h2>
        <button type="button" onClick={onClose} aria-label={tr("Close")} className="rounded p-1 text-xl leading-none text-neutral-500 hover:bg-neutral-100">×</button>
      </header>
      <div className="min-h-0 flex-1 overflow-auto">{children}</div>
    </aside>
  );
}

// ---------------------------------------------------------------- one business

function BusinessDetail({ b, reload }: { b: BusinessDTO; reload: () => Promise<void> }) {
  const { tr, locale } = useI18n();
  const { me, switchEntity } = useSession();
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const here = me?.tenant.id === b.id;
  // the operator works inside a business only while helping; leaving is allowed once there is somewhere else to go
  const member = !!me?.tenants.some((t) => t.id === b.id);

  async function patch(body: { modules?: string[]; status?: "active" | "suspended" }, label: string, ok: string) {
    setBusy(label);
    setNote(null);
    try {
      await send(`/api/platform/businesses/${b.id}`, "PATCH", body, label);
      await reload();
      setNote({ ok: true, text: ok });
    } catch (x) {
      setNote({ ok: false, text: tr(errorText(x)) });
    } finally {
      setBusy(null);
    }
  }
  const toggle = (key: string, on: boolean) => {
    const name = tr(MODULE_INFO.find((m) => m.key === key)!.name);
    return patch({ modules: on ? [...b.modules, key] : b.modules.filter((m) => m !== key) }, `module ${key}`, on ? tr("{name} is on. Its people see it the next time a screen loads.", { name }) : tr("{name} is off. Its menu and screens are closed for this business.", { name }));
  };
  async function openIt() {
    setBusy("open");
    try {
      const r = await send<{ entityId: number }>(`/api/platform/businesses/${b.id}/open`, "POST", {}, `Open ${b.name}`);
      await switchEntity(r.entityId);
    } catch (x) {
      setNote({ ok: false, text: tr(errorText(x)) });
      setBusy(null);
    }
  }
  async function leaveIt() {
    if (!window.confirm(tr("Leave {name}? You stop seeing its screens until you open it again. Its data and people are not touched.", { name: b.name }))) return;
    setBusy("leave");
    setNote(null);
    try {
      const r = await sendNow<{ entityId: number }>(`/api/platform/businesses/${b.id}/leave`, "POST", {});
      await switchEntity(r.entityId);
    } catch (x) {
      setNote({ ok: false, text: tr(errorText(x)) });
      setBusy(null);
    }
  }
  const suspended = b.status === "suspended";

  return (
    <div className="space-y-5 p-4" data-testid="biz-detail">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <StatusBadge status={b.status} />
        <span className="text-neutral-600">{tr(PLANS[b.plan]?.name ?? b.plan)}</span>
        <span className="text-neutral-400">·</span>
        <span className="text-neutral-600">{tr("since {date}", { date: formatDay(b.createdAt.slice(0, 10), locale) })}</span>
      </div>

      <div className="flex flex-wrap gap-2">
        {here ? (
          <span className="rounded-lg bg-orange-50 px-3 py-2 text-sm text-orange-900">{tr("You are working in this business")}</span>
        ) : (
          <button type="button" onClick={() => void openIt()} disabled={!!busy} data-testid="biz-open" className="rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-white disabled:opacity-40">
            {tr("Open this business")}
          </button>
        )}
        {member && (
          <button type="button" onClick={() => void leaveIt()} disabled={!!busy || (me?.tenants.length ?? 0) < 2} data-testid="biz-leave"
            title={(me?.tenants.length ?? 0) < 2 ? tr("Open or create another business first, so you have somewhere to go.") : undefined}
            className="rounded-lg border border-neutral-300 px-3 py-2 text-sm font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-40">
            {tr("Leave this business")}
          </button>
        )}
        <button type="button" disabled={!!busy} data-testid={suspended ? "biz-reactivate" : "biz-suspend"}
          onClick={() => {
            if (!suspended && !window.confirm(tr("Suspend {name}? Its people can still sign in, but every screen is closed and nothing can be changed until you reactivate it.", { name: b.name }))) return;
            void patch({ status: suspended ? "active" : "suspended" }, "status", suspended ? tr("Reactivated: everything works again.") : tr("Suspended: its people see a notice and can't change anything."));
          }}
          className={`rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-40 ${suspended ? "border-emerald-600 text-emerald-700 hover:bg-emerald-50" : "border-red-300 text-red-700 hover:bg-red-50"}`}>
          {suspended ? tr("Reactivate") : tr("Suspend")}
        </button>
      </div>
      {!here && <p className="-mt-3 text-xs text-neutral-500">{tr("Opening a business adds you as one of its administrators. The owner sees you on their Users screen and can remove you.")}</p>}
      {note && <p role={note.ok ? "status" : "alert"} className={`rounded px-3 py-2 text-sm ${note.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`} data-testid="biz-note">{note.text}</p>}

      <section>
        <h3 className="mb-2 text-sm font-semibold">{tr("Owner")}</h3>
        {b.owners.length ? (
          <ul className="space-y-1.5 text-sm">
            {b.owners.map((o) => (
              <li key={o.username} className="rounded-lg border border-neutral-200 px-3 py-2">
                <span className="font-medium">{o.displayName}</span> <span className="font-mono text-xs text-neutral-500">{o.username}</span>
                <span className="block break-all text-xs text-neutral-500">{[o.email, o.phone].filter(Boolean).join(" · ") || tr("No email or mobile number")}</span>
                <span className="block text-xs text-neutral-500">{o.lastLoginAt ? tr("Last signed in {date}", { date: new Date(o.lastLoginAt).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }) }) : tr("Has not signed in yet")}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-neutral-500">{tr("No owner yet")}</p>
        )}
      </section>

      <section>
        <h3 className="mb-1 text-sm font-semibold">{tr("Modules")}</h3>
        <p className="mb-2 text-xs text-neutral-500">{tr("What this business's people can use. The plan sets where it starts; switch single modules on or off here. All modules are free for now.")}</p>
        <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200" data-testid="biz-modules">
          {MODULE_INFO.map((m) => {
            const on = b.modules.includes(m.key);
            const access = moduleAccess(b.plan, m.key);
            const always = m.key === "admin";
            return (
              <li key={m.key}>
                <label className={`relative flex items-start gap-3 px-3 py-2.5 ${always ? "" : "cursor-pointer hover:bg-neutral-50"}`} data-testid={`mod-row-${m.key}`}>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2">
                      <span className="text-sm font-medium">{tr(m.name)}</span>
                      <span className={`rounded px-1.5 text-[11px] ${access.included ? "bg-neutral-100 text-neutral-600" : "bg-sky-50 text-sky-800"}`}>{access.included ? tr("In the plan") : tr("Extra, free for now")}</span>
                    </span>
                    <span className="block text-xs text-neutral-500">{tr(m.sees)}</span>
                  </span>
                  <input type="checkbox" role="switch" className="peer sr-only" checked={on || always} disabled={always || !!busy || (!on && !access.allowed)}
                    onChange={(e) => void toggle(m.key, e.target.checked)} data-testid={`mod-${m.key}`} aria-label={tr(m.name)} />
                  <span aria-hidden className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition peer-focus-visible:ring-2 peer-focus-visible:ring-orange-300 ${on || always ? "bg-brand" : "bg-neutral-300"} ${always ? "opacity-50" : ""}`}>
                    <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on || always ? "left-[1.375rem]" : "left-0.5"}`} />
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </section>

      <section>
        <h3 className="mb-2 text-sm font-semibold">{tr("Entities")}</h3>
        <ul className="space-y-1 text-sm">
          {b.entities.map((e) => (
            <li key={e.id} className="flex justify-between gap-3 rounded-lg bg-neutral-50 px-3 py-2">
              <span className="truncate">{e.name}</span>
              <span className="shrink-0 text-xs text-neutral-500">{people(tr, e.people)}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- a new business

function NewBusiness({ onCreated }: { onCreated: (id: number, text: string) => Promise<void> }) {
  const { tr } = useI18n();
  const [f, setF] = useState({
    name: "",
    nameLocal: "",
    plan: "trade",
    orgType: "retail",
    owner: { displayName: "", username: "", email: "", phone: "", access: "password" as "password" | "invite", password: "" },
  });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const o = f.owner;
  const setO = (patch: Partial<typeof o>) => setF({ ...f, owner: { ...o, ...patch } });

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const r = await send<{ tenantId: number }>("/api/platform/businesses", "POST", {
        name: f.name,
        nameLocal: f.nameLocal || null,
        plan: f.plan,
        orgType: f.orgType,
        localLanguage: "te",
        owner: { ...o, email: o.email || null, phone: o.phone || null, password: o.access === "password" ? o.password : null },
      }, `Create business ${f.name}`);
      await onCreated(r.tenantId, o.access === "invite"
        ? tr("{name} is ready. An invitation was emailed to {email} to choose a password.", { name: f.name, email: o.email })
        : tr("{name} is ready. Tell {owner} to sign in as {username} with the temporary password; they will choose their own.", { name: f.name, owner: o.displayName, username: o.username }));
    } catch (x) {
      setErr(tr(errorText(x)));
    } finally {
      setBusy(false);
    }
  }

  const field = "w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-orange-200";
  const label = (text: string, children: ReactNode, hint?: string) => (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-neutral-700">{text}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-neutral-500">{hint}</span>}
    </label>
  );
  return (
    <form onSubmit={create} className="space-y-5 p-4" data-testid="biz-form">
      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-semibold">{tr("The business")}</legend>
        {label(tr("Business name *"), <input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={field} name="name" autoFocus />)}
        {label(tr("Name in Telugu"), <input value={f.nameLocal} onChange={(e) => setF({ ...f, nameLocal: e.target.value })} className={field} name="nameLocal" />)}
        <div className="space-y-2">
          <span className="block text-sm font-medium text-neutral-700">{tr("Plan")}</span>
          {Object.entries(PLANS).map(([k, p]) => (
            <label key={k} className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm ${f.plan === k ? "border-brand bg-orange-50" : "border-neutral-200"}`}>
              <input type="radio" name="plan" className="mt-1 accent-brand" checked={f.plan === k} onChange={() => setF({ ...f, plan: k, orgType: PLAN_DEFAULT_TYPE[k] ?? f.orgType })} data-testid={`plan-${k}`} />
              <span>
                <span className="block font-medium">{tr(p.name)}</span>
                <span className="block text-xs text-neutral-500">{tr(p.description)}</span>
                <span className="block text-xs text-neutral-500">{tr("{n} modules", { n: planModules(k).length })}</span>
              </span>
            </label>
          ))}
        </div>
        {label(tr("Business type"),
          <select value={f.orgType} onChange={(e) => setF({ ...f, orgType: e.target.value })} className={`${field} bg-white`} name="orgType">
            {BUSINESS_TYPES.map(([k, l]) => <option key={k} value={k}>{tr(l)}</option>)}
          </select>,
          tr("Sets the starting units, categories and storage places."))}
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-semibold">{tr("The owner")}</legend>
        {label(tr("Owner's name *"), <input required value={o.displayName} onChange={(e) => setO({ displayName: e.target.value })} className={field} name="ownerName" />)}
        {label(tr("Username *"), <input required value={o.username} onChange={(e) => setO({ username: e.target.value.toLowerCase().replace(/\s/g, "") })} className={`${field} font-mono`} name="ownerUsername" minLength={3} maxLength={32} autoCapitalize="none" spellCheck={false} />, tr("Used to sign in; can't be changed later."))}
        <div className="grid gap-3 sm:grid-cols-2">
          {label(tr("Email"), <input type="email" value={o.email} onChange={(e) => setO({ email: e.target.value })} className={field} name="ownerEmail" autoCapitalize="none" />)}
          {label(tr("Mobile number"), <input value={o.phone} onChange={(e) => setO({ phone: e.target.value })} className={field} name="ownerPhone" inputMode="tel" placeholder="98xxxxxxxx" />)}
        </div>
        <p className="-mt-1 text-xs text-neutral-500">{tr("Email or mobile number, or both. With the mobile number the owner can use the WhatsApp assistant.")}</p>
        <div className="space-y-2">
          <span className="block text-sm font-medium text-neutral-700">{tr("How the owner signs in the first time")}</span>
          <label className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm ${o.access === "password" ? "border-brand bg-orange-50" : "border-neutral-200"}`}>
            <input type="radio" name="access" className="mt-1 accent-brand" checked={o.access === "password"} onChange={() => setO({ access: "password" })} data-testid="access-password" />
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{tr("A temporary password you give them")}</span>
              <span className="block text-xs text-neutral-500">{tr("They choose their own the first time they sign in.")}</span>
              {o.access === "password" && (
                <input required value={o.password} onChange={(e) => setO({ password: e.target.value })} className={`${field} mt-2 bg-white font-mono`} name="ownerPassword" minLength={8} placeholder={tr("at least 8 characters")} autoComplete="off" />
              )}
            </span>
          </label>
          <label className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm ${o.access === "invite" ? "border-brand bg-orange-50" : "border-neutral-200"}`}>
            <input type="radio" name="access" className="mt-1 accent-brand" checked={o.access === "invite"} onChange={() => setO({ access: "invite" })} data-testid="access-invite" />
            <span>
              <span className="block font-medium">{tr("Email them an invitation link")}</span>
              <span className="block text-xs text-neutral-500">{tr("They choose their password from the link (valid 7 days). Needs their email.")}</span>
            </span>
          </label>
        </div>
      </fieldset>
      {err && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
      <button type="submit" disabled={busy} data-testid="biz-create" className="w-full rounded-lg bg-brand py-2.5 text-sm font-semibold text-white disabled:opacity-40">
        {busy ? tr("Creating…") : tr("Create business")}
      </button>
    </form>
  );
}
