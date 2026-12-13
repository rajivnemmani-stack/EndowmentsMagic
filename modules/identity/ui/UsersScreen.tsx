"use client";
import { useMemo, useState } from "react";
import { ApiRejected, AuditLine, type EntityDTO, errorText, fillNodes, inputClass, msg, QueuedOffline, send, sendNow, useI18n, useJson } from "@/modules/platform/client";
import { PERMISSIONS } from "../permissions";
import { AccessMatrix } from "./AccessMatrix";
import { RequirePermission, useBusiness, useSession } from "./session";
import type { RoleDTO, UserDTO } from "../types";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

const ENTITY_COLUMNS = [msg("Temple / entity"), msg("Your role"), msg("People"), msg("Created"), ""];
const USER_COLUMNS = [msg("Name"), msg("Username"), msg("Mobile"), msg("Email"), msg("Role"), msg("Status"), msg("Last sign-in")];

type Tab = "users" | "roles" | "access" | "entities";
const TAB_KEYS: Tab[] = ["users", "roles", "access", "entities"];

export function UsersScreen() {
  return (
    <RequirePermission permission="users.manage">
      <Users />
    </RequirePermission>
  );
}

const NO_ROLES: RoleDTO[] = [];

function Users() {
  const { data, error, reload: load, setData } = useJson<{ users: UserDTO[]; roles: RoleDTO[] }>("/api/users");
  const users = data?.users ?? null;
  const roles = data?.roles ?? NO_ROLES;
  const setRoles = (r: RoleDTO[]) => setData((d) => d && { ...d, roles: r });
  // the tab is in the address (?tab=roles), so the menu can link straight to it
  const sp = useSearchParams();
  const router = useRouter();
  const setTab = (k: Tab) => router.replace(`/users?tab=${k}`);
  const { me, can } = useSession();
  const { tr } = useI18n();
  const { trade, w } = useBusiness();
  // temples run several units (temple / annadanam / goshala) with their own roles (EO, clerk…) and
  // per-module access; a trader has his one shop and just his people, so he gets the Users tab only
  const shownTabs: readonly Tab[] = trade ? ["users"] : can("entities.manage") || (me?.entities.length ?? 0) > 1 ? TAB_KEYS : ["users", "roles", "access"];
  const tab: Tab = shownTabs.find((k) => k === sp.get("tab")) ?? "users";


  return (
    <div className="flex min-h-0 flex-1 flex-col bg-neutral-50">
      <div className="flex items-end gap-1 border-b border-neutral-200 bg-white px-4 pt-2" role="tablist">
        {shownTabs.map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`-mb-px rounded-t border px-4 py-2 text-sm ${tab === k ? "border-neutral-200 border-b-white bg-white font-semibold" : "border-transparent text-neutral-600"}`}>
            {k === "users" ? (users ? tr("Users ({n})", { n: users.length }) : tr("Users")) : k === "roles" ? tr("Roles / user groups ({n})", { n: roles.length }) : k === "access" ? tr("Access by module") : tr("Temples / entities ({n})", { n: me?.entities.length ?? 0 })}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="m-4 rounded bg-red-50 p-3 text-red-700">{tr(error)}</p>}
      {me && tab !== "entities" && (
        <p className="border-b border-neutral-200 bg-orange-50 px-4 py-1.5 text-xs text-orange-900">
          {fillNodes(w("usersLead"), { name: <b>{tr(me.entity.name)}</b> })}
        </p>
      )}
      {tab === "entities" && <EntitiesTab />}
      {users && tab !== "entities" &&
        (tab === "users" ? (
          <UsersTab users={users} roles={roles} onChange={load} />
        ) : tab === "access" ? (
          <AccessMatrix roles={roles} onSaved={(r) => setRoles(r)} />
        ) : (
          <RolesTab roles={roles} onChange={(r) => setRoles(r)} reload={load} />
        ))}
    </div>
  );
}

// ---------------- users ----------------

function UsersTab({ users, roles, onChange }: { users: UserDTO[]; roles: RoleDTO[]; onChange: () => Promise<void> }) {
  const { me } = useSession();
  // someone who already works at another temple can be added there; a business has just its own people
  const { trade, w } = useBusiness();
  const { tr, locale } = useI18n();
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const roleName = useMemo(() => new Map(roles.map((r) => [r.id, r.name])), [roles]);
  const shown = users.filter((u) => !q || `${u.username} ${u.displayName} ${u.phone ?? ""} ${u.email ?? ""}`.toLowerCase().includes(q.toLowerCase()));
  const current = typeof editing === "number" ? users.find((u) => u.id === editing) : undefined;

  return (
    <div className="flex min-h-0 flex-1">
      <section className="flex min-w-0 flex-1 flex-col bg-white">
        <div className="flex items-center gap-3 border-b border-neutral-200 px-4 py-2">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Search name, username, mobile or email…")} className="w-72 rounded border border-neutral-300 px-2 py-1.5 text-sm" />
{!trade && (
          <button type="button" onClick={() => setAdding((v) => !v)} data-testid="add-existing-user" className="ml-auto rounded border border-neutral-300 px-3 py-1.5 text-sm" title={w("existingUserHint")}>
            {tr("+ Add existing user")}
          </button>
          )}
          <button type="button" onClick={() => setEditing("new")} data-testid="new-user" className="rounded bg-brand px-3 py-1.5 text-sm font-semibold text-white">{tr("+ New user")}</button>
        </div>
        {adding && <AddExisting roles={roles} onDone={async () => { setAdding(false); await onChange(); }} />}
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full border-separate border-spacing-0 text-sm" data-testid="users-table">
            <thead className="sticky top-0 bg-neutral-100 text-left text-xs uppercase tracking-wide text-neutral-600">
              <tr>
                {USER_COLUMNS.map((h, i) => (
                  // on a phone: name, role and status
                  <th key={h} className={`border-b border-neutral-200 px-3 py-2 ${[1, 2, 3, 6].includes(i) ? "hidden md:table-cell" : ""}`}>{tr(h)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((u) => (
                <tr key={u.id} onClick={() => setEditing(u.id)} data-testid={`user-row-${u.username}`}
                  className={`cursor-pointer ${editing === u.id ? "bg-orange-50" : "hover:bg-neutral-50"} ${u.active ? "" : "text-neutral-400"}`}>
                  <td className="border-b border-neutral-100 px-3 py-2 font-medium">
                    {u.displayName} {u.id === me?.id && <span className="ml-1 rounded bg-neutral-100 px-1.5 text-xs text-neutral-600">{tr("you")}</span>}
                  </td>
                  <td className="hidden border-b border-neutral-100 px-3 py-2 font-mono text-xs md:table-cell">{u.username}</td>
                  <td className="hidden border-b border-neutral-100 px-3 py-2 md:table-cell">{u.phone ?? "-"}</td>
                  <td className="hidden max-w-[14rem] truncate border-b border-neutral-100 px-3 py-2 md:table-cell">{u.email ?? "-"}</td>
                  <td className="border-b border-neutral-100 px-3 py-2">{tr(roleName.get(u.roleId) ?? "")}</td>
                  <td className="border-b border-neutral-100 px-3 py-2">
                    {!u.active ? (
                      <Badge tone="grey">{tr("No access here")}</Badge>
                    ) : u.locked ? (
                      <Badge tone="red">{tr("Locked (wrong passwords)")}</Badge>
                    ) : u.mustChangePassword ? (
                      <Badge tone="amber">{tr("Temporary password")}</Badge>
                    ) : (
                      <Badge tone="green">{tr("Active")}</Badge>
                    )}
                  </td>
                  <td className="hidden border-b border-neutral-100 px-3 py-2 text-neutral-500 md:table-cell">{u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString(locale) : tr("Never")}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="px-4 py-3 text-xs text-neutral-500">
            {tr("Users are never deleted (their name stays on past records) — deactivate them instead. Each username and mobile number can belong to only one person.")}
          </p>
        </div>
      </section>
      {editing !== null && (
        <UserForm key={String(editing)} user={current} roles={roles} isMe={current?.id === me?.id}
          onDone={async () => { await onChange(); setEditing(null); }} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}

function Badge({ tone, children }: { tone: "green" | "amber" | "red" | "grey"; children: React.ReactNode }) {
  const c = { green: "bg-emerald-50 text-emerald-700", amber: "bg-amber-50 text-amber-800", red: "bg-red-50 text-red-700", grey: "bg-neutral-100 text-neutral-500" }[tone];
  return <span className={`rounded-full px-2 py-0.5 text-xs ${c}`}>{children}</span>;
}

function UserForm({ user, roles, isMe, onDone, onClose }: { user?: UserDTO; roles: RoleDTO[]; isMe: boolean; onDone: () => Promise<void>; onClose: () => void }) {
  const [f, setF] = useState({
    username: user?.username ?? "",
    displayName: user?.displayName ?? "",
    phone: user?.phone ?? "",
    email: user?.email ?? "",
    // a new person starts with the least they can work with (Staff / Clerk), never as an owner by accident
    roleId: user?.roleId ?? roles.find((r) => r.code === "staff" || r.code === "clerk")?.id ?? roles.find((r) => r.code !== "admin")?.id ?? roles[0]?.id ?? 0,
    active: user?.active ?? true,
    password: "",
  });
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const role = roles.find((r) => r.id === f.roleId);
  const { tr } = useI18n();
  // the EO is a temple's approver; a business has no approvals, so the role is only listed if someone has it
  const { trade } = useBusiness();
  const pickable = trade ? roles.filter((r) => r.code !== "eo" || r.id === f.roleId) : roles;
  const { w } = useBusiness();
  const { me } = useSession();

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      if (user) await send(`/api/users/${user.id}`, "PUT", { displayName: f.displayName, phone: f.phone, email: f.email, roleId: f.roleId, active: f.active }, `Update user ${user.username}`);
      // carries a password: sent now, never kept in the browser's offline queue
      else await sendNow("/api/users", "POST", { username: f.username, displayName: f.displayName, phone: f.phone, email: f.email, roleId: f.roleId, password: f.password, mustChangePassword: true });
      await onDone();
    } catch (e2) {
      setErr(tr(e2 instanceof QueuedOffline || e2 instanceof ApiRejected ? e2.message : errorText(e2)));
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    if (!user || f.password.length < 8) return setErr(isMe ? tr("Type the new password (at least 8 characters) first") : tr("Type a temporary password (at least 8 characters) first"));
    try {
      await sendNow(`/api/users/${user.id}/password`, "POST", { password: f.password, mustChangePassword: true });
      // your own password is yours at once; for someone else it is temporary until they choose theirs
      setOk(isMe ? tr("Password changed. Use it the next time you sign in.") : tr("Temporary password set. Tell {name} to sign in with it — they'll be asked to choose their own.", { name: user.displayName }));
      setF({ ...f, password: "" });
    } catch (e2) {
      setErr(tr(errorText(e2)));
    }
  }

  return (
    <aside className="fixed inset-0 z-30 overflow-auto bg-white sm:static sm:inset-auto sm:z-auto sm:w-[25rem] sm:shrink-0 sm:border-l sm:border-neutral-200">
      <form onSubmit={save} className="space-y-4 p-4" data-testid="user-form" onKeyDown={(e) => e.key === "Escape" && onClose()}>
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">{user ? tr("Edit {name}", { name: user.displayName }) : tr("New user")}</h2>
          <button type="button" aria-label={tr("Close")} onClick={onClose} className="text-neutral-400">×</button>
        </div>
        {!user && me && (
          <div className="space-y-1 rounded-md bg-orange-50 px-3 py-2 text-sm text-orange-900" data-testid="user-form-where">
            <p>{fillNodes(tr("Adds a person to {name}. They will see this business's data, as far as their role allows."), { name: <b>{tr(me.entity.name)}</b> })}</p>
            {me.isPlatformAdmin && (
              <p>{fillNodes(tr("For someone with a business of their own, use {link} instead."), { link: <Link href="/platform" className="font-semibold underline">{tr("+ New business")}</Link> })}</p>
            )}
          </div>
        )}
        <label className="block text-sm">
          <span className="mb-1 block text-neutral-600">{tr("Full name *")}</span>
          <input autoFocus required value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} className={inputClass} name="displayName" />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-neutral-600">{tr("Username *")} <span className="text-xs text-neutral-400">{tr("(used to sign in; can't be changed later)")}</span></span>
          <input required disabled={!!user} value={f.username} onChange={(e) => setF({ ...f, username: e.target.value.toLowerCase().replace(/\s/g, "") })}
            className={`${inputClass} font-mono disabled:bg-neutral-50`} name="username" placeholder={tr("e.g. ramesh")} minLength={3} maxLength={32} />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-neutral-600">{tr("Mobile number")} <span className="text-xs text-neutral-400">{tr("(optional, must be unique)")}</span></span>
          <input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} className={inputClass} name="phone" inputMode="tel" placeholder="98xxxxxxxx" />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-neutral-600">{tr("Email")} <span className="text-xs text-neutral-400">{tr("(optional; to sign in with it and reset a forgotten password)")}</span></span>
          <input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} className={inputClass} name="email" autoCapitalize="none" spellCheck={false} placeholder="name@example.com" />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-neutral-600">{tr("Role *")}</span>
          <select disabled={isMe} value={f.roleId} onChange={(e) => setF({ ...f, roleId: Number(e.target.value) })} className={inputClass} name="role">
            {pickable.map((r) => (
              <option key={r.id} value={r.id}>{tr(r.name)}</option>
            ))}
          </select>
          {role?.description && <span className="mt-1 block text-xs text-neutral-500">{tr(role.description)}</span>}
          {isMe && <span className="mt-1 block text-xs text-neutral-500">{tr("You can't change your own role.")}</span>}
        </label>
        {user && (
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5" disabled={isMe} checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} name="active" />
            <span>
              {w("canWorkHere")}
              <span className="block text-xs text-neutral-500">{w("canWorkHereHint")}</span>
            </span>
          </label>
        )}
        <label className="block text-sm">
          <span className="mb-1 block text-neutral-600">{isMe ? tr("New password") : user ? tr("New temporary password") : tr("Temporary password *")}</span>
          <input type={isMe ? "password" : "text"} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} className={`${inputClass} font-mono`} name="password"
            required={!user} minLength={user ? undefined : 8} placeholder={tr("at least 8 characters")} autoComplete={isMe ? "new-password" : "off"} />
          <span className="mt-1 block text-xs text-neutral-500">{isMe ? tr("This becomes your password straight away.") : tr("They will be asked to choose their own password the first time they sign in.")}</span>
        </label>
        {user && (
          <button type="button" onClick={() => void reset()} className="rounded border border-neutral-300 px-3 py-1.5 text-sm" data-testid="reset-password">
            {isMe ? tr("Change my password") : user.locked ? tr("Set temporary password & unlock") : tr("Set temporary password")}
          </button>
        )}
        {user && user.otherAccess.length > 0 && (
          <div className="rounded border border-neutral-200 px-3 py-2 text-xs text-neutral-600">
            {tr("Also works in:")}{" "}
            {user.otherAccess.map((a) => tr(a.active ? "{org} ({role})" : "{org} ({role}, no access)", { org: tr(a.orgName), role: tr(a.role) })).join(" · ")}
          </div>
        )}
        {user && <AuditLine className="block text-xs text-neutral-500" updatedBy={user.updatedBy} updatedAt={user.updatedAt} createdBy={user.createdBy} createdAt={user.createdAt} />}
        {err && <p role="alert" className="rounded bg-red-50 px-2 py-1.5 text-sm text-red-700">{err}</p>}
        {ok && <p role="status" className="rounded bg-emerald-50 px-2 py-1.5 text-sm text-emerald-800">{ok}</p>}
        <div className="flex gap-2 pt-2">
          <button type="submit" disabled={busy} className="rounded bg-brand px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-50">{user ? tr("Save") : tr("Create user")}</button>
          <button type="button" onClick={onClose} className="rounded border border-neutral-300 px-3 py-1.5 text-sm">{tr("Cancel")}</button>
        </div>
      </form>
    </aside>
  );
}

// ---------------- roles ----------------

function RolesTab({ roles, onChange, reload }: { roles: RoleDTO[]; onChange: (r: RoleDTO[]) => void; reload: () => Promise<void> }) {
  const { tr } = useI18n();
  const [selected, setSelected] = useState<number | "new">(roles[0]?.id ?? "new");
  const role = typeof selected === "number" ? roles.find((r) => r.id === selected) : undefined;
  return (
    <div className="flex min-h-0 flex-1">
      <aside className="w-72 shrink-0 overflow-auto border-r border-neutral-200 bg-white">
        {roles.map((r) => (
          <button key={r.id} type="button" onClick={() => setSelected(r.id)} data-testid={`role-${r.code}`}
            className={`block w-full border-b border-neutral-100 px-4 py-3 text-left ${selected === r.id ? "bg-orange-50" : "hover:bg-neutral-50"}`}>
            <div className="flex items-center justify-between">
              <span className="font-medium">{tr(r.name)}</span>
              <span className="text-xs text-neutral-500">{tr(r.userCount === 1 ? "{n} user" : "{n} users", { n: r.userCount })}</span>
            </div>
            <div className="text-xs text-neutral-500">{tr(r.isSystem ? "Built-in · {n} permissions" : "Custom · {n} permissions", { n: r.permissions.length })}</div>
          </button>
        ))}
        <button type="button" onClick={() => setSelected("new")} className="block w-full px-4 py-3 text-left text-sm font-semibold text-brand hover:bg-neutral-50" data-testid="new-role">
          {tr("+ New role")}
        </button>
      </aside>
      <RoleForm key={String(selected)} role={role} onSaved={(r, id) => { onChange(r); if (id) setSelected(id); }} reload={reload} />
    </div>
  );
}

function RoleForm({ role, onSaved, reload }: { role?: RoleDTO; onSaved: (roles: RoleDTO[], selectId?: number) => void; reload: () => Promise<void> }) {
  const locked = role?.code === "admin";
  const [f, setF] = useState({ name: role?.name ?? "", description: role?.description ?? "", permissions: new Set(role?.permissions ?? ["projections.view"]) });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const modules = [...new Set(PERMISSIONS.map((p) => p.module))];
  const { tr, lang } = useI18n();

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    try {
      const payload = { name: f.name, description: f.description, permissions: [...f.permissions] };
      const { roles } = role
        ? await send<{ roles: RoleDTO[] }>(`/api/roles/${role.id}`, "PUT", payload, `Update role ${f.name}`)
        : await send<{ roles: RoleDTO[] }>("/api/roles", "POST", payload, `Create role ${f.name}`);
      onSaved(roles, role ? undefined : roles.find((r) => r.name === f.name)?.id);
      setMsg({ ok: true, text: tr("Saved. People with this role get the new access the next time a screen loads.") });
    } catch (e2) {
      setMsg({ ok: false, text: tr(errorText(e2)) });
    }
  }
  async function remove() {
    if (!role || !window.confirm(tr('Delete the role "{name}"?', { name: tr(role.name) }))) return;
    try {
      const { roles } = await send<{ roles: RoleDTO[] }>(`/api/roles/${role.id}`, "DELETE", undefined, `Delete role ${role.name}`);
      onSaved(roles, roles[0]?.id);
      await reload();
    } catch (e2) {
      setMsg({ ok: false, text: tr(errorText(e2)) });
    }
  }
  const toggle = (code: string) => {
    const next = new Set(f.permissions);
    if (next.has(code)) next.delete(code);
    else next.add(code);
    setF({ ...f, permissions: next });
  };

  return (
    <form onSubmit={save} className="min-w-0 flex-1 space-y-5 overflow-auto bg-white p-6" data-testid="role-form">
      <div className="grid max-w-2xl grid-cols-2 gap-4">
        <label className="block text-sm">
          <span className="mb-1 block text-neutral-600">{tr("Role name *")}</span>
          <input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className="w-full rounded border border-neutral-300 px-2 py-1.5" name="roleName" />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-neutral-600">{tr("Description")}</span>
          <input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className="w-full rounded border border-neutral-300 px-2 py-1.5" />
        </label>
      </div>
      {locked && <p className="rounded bg-neutral-100 px-3 py-2 text-sm text-neutral-700">{tr("The Administrator role always has full access, so nobody can be locked out.")}</p>}
      <div className="grid max-w-4xl grid-cols-2 gap-4">
        {modules.map((m) => (
          <fieldset key={m} className="rounded-lg border border-neutral-200 p-4">
            <legend className="px-1 text-sm font-semibold">{tr(m)}</legend>
            {PERMISSIONS.filter((p) => p.module === m).map((p) => (
              <label key={p.code} className="flex items-start gap-2 py-1 text-sm">
                <input type="checkbox" className="mt-0.5" disabled={locked} checked={locked || f.permissions.has(p.code)} onChange={() => toggle(p.code)} data-perm={p.code} />
                <span>{lang === "te" ? p.te : p.en}</span>
              </label>
            ))}
          </fieldset>
        ))}
      </div>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`max-w-2xl rounded px-3 py-2 text-sm ${msg.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{msg.text}</p>}
      <div className="flex gap-3">
        <button type="submit" className="rounded bg-brand px-4 py-1.5 text-sm font-semibold text-white">{role ? tr("Save role") : tr("Create role")}</button>
        {role && !role.isSystem && (
          <button type="button" onClick={() => void remove()} className="text-sm text-red-600 hover:underline">{tr("Delete role")}</button>
        )}
      </div>
    </form>
  );
}

// ---------------- access for someone who already has a login ----------------

function AddExisting({ roles, onDone }: { roles: RoleDTO[]; onDone: () => Promise<void> }) {
  const [username, setUsername] = useState("");
  const [roleId, setRoleId] = useState(roles.find((r) => r.code === "eo")?.id ?? roles[0]?.id ?? 0);
  const { w } = useBusiness();
  const [err, setErr] = useState<string | null>(null);
  const { tr } = useI18n();
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      await send("/api/users/access", "POST", { username: username.trim().toLowerCase(), roleId }, `Give ${username} access`);
      await onDone();
    } catch (x) {
      setErr(tr(errorText(x)));
    }
  }
  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3 border-b border-neutral-200 bg-neutral-50 px-4 py-3 text-sm" data-testid="add-existing-form">
      <p className="w-full text-neutral-600">{w("addExistingLead")}</p>
      <label><span className="mb-1 block text-neutral-600">{tr("Their username")}</span>
        <input required value={username} onChange={(e) => setUsername(e.target.value)} className="rounded border border-neutral-300 px-2 py-1.5 font-mono" />
      </label>
      <label><span className="mb-1 block text-neutral-600">{tr("Role here")}</span>
        <select value={roleId} onChange={(e) => setRoleId(Number(e.target.value))} className="rounded border border-neutral-300 px-2 py-1.5">
          {roles.map((r) => <option key={r.id} value={r.id}>{tr(r.name)}</option>)}
        </select>
      </label>
      <button type="submit" className="rounded bg-brand px-3 py-1.5 font-semibold text-white">{tr("Give access")}</button>
      {err && <p role="alert" className="w-full text-red-700">{err}</p>}
    </form>
  );
}

// ---------------- entities (temples / units) ----------------

function EntitiesTab() {
  const { me, can, switchEntity } = useSession();
  const { tr, locale } = useI18n();
  const { data, reload: load } = useJson<{ entities: EntityDTO[] }>("/api/entities");
  const list = data?.entities ?? null;
  const [creating, setCreating] = useState(false);
  const [f, setF] = useState({ name: "", nameLocal: "", copy: true });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function create(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const r = await send<{ id: number }>("/api/entities", "POST", { name: f.name, nameLocal: f.nameLocal || null, orgType: "temple", localLanguage: "te", copyFromActive: f.copy }, `Create entity ${f.name}`);
      if (confirm(tr("{name} is ready. Switch to it now to add its people?", { name: f.name }))) await switchEntity(r.id);
      setCreating(false);
      setF({ name: "", nameLocal: "", copy: true });
      await load();
    } catch (x) {
      setErr(tr(errorText(x)));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="min-h-0 flex-1 overflow-auto bg-white p-4">
      <div className="mb-3 flex max-w-4xl items-start gap-3">
        <p className="text-sm text-neutral-600">{tr("Each temple / entity keeps its own items, stock, sales, purchases and people. The EO can switch between them (top-left name) and see all of them together on the Dashboard.")}</p>
        {can("entities.manage") && (
          <button type="button" onClick={() => setCreating((v) => !v)} data-testid="new-entity" className="ml-auto shrink-0 rounded bg-brand px-3 py-1.5 text-sm font-semibold text-white">{tr("+ New temple / entity")}</button>
        )}
      </div>
      {creating && (
        <form onSubmit={create} className="mb-4 max-w-4xl space-y-3 rounded border border-neutral-200 bg-neutral-50 p-4 text-sm" data-testid="entity-form">
          <div className="grid grid-cols-2 gap-3">
            <label><span className="mb-1 block font-medium">{tr("Name (English) *")}</span>
              <input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className="w-full rounded border border-neutral-300 px-2 py-1.5" placeholder={tr("Sri ... Devasthanam")} />
            </label>
            <label><span className="mb-1 block font-medium">{tr("Name (Telugu)")}</span>
              <input value={f.nameLocal} onChange={(e) => setF({ ...f, nameLocal: e.target.value })} className="w-full rounded border border-neutral-300 px-2 py-1.5" />
            </label>
          </div>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={f.copy} onChange={(e) => setF({ ...f, copy: e.target.checked })} className="mt-1" />
            <span>{fillNodes(tr("Start with a copy of {name}'s items, recipes, prices and vendors"), { name: <b>{tr(me?.entity.name ?? "")}</b> })} <span className="text-neutral-500">{tr("(no stock, sales or purchases are copied — it can change everything afterwards)")}</span></span>
          </label>
          {err && <p role="alert" className="text-red-700">{err}</p>}
          <button type="submit" disabled={busy} className="rounded bg-brand px-4 py-1.5 font-semibold text-white disabled:opacity-50">{tr("Create")}</button>
        </form>
      )}
      <table className="w-full max-w-4xl border-separate border-spacing-0 text-sm" data-testid="entities-table">
        <thead className="text-left text-xs uppercase tracking-wide text-neutral-600">
          <tr>{ENTITY_COLUMNS.map((h) => <th key={h} className="border-b border-neutral-200 px-3 py-2">{h && tr(h)}</th>)}</tr>
        </thead>
        <tbody>
          {(list ?? []).map((e) => (
            <tr key={e.id} className={e.id === me?.entity.id ? "bg-orange-50" : ""}>
              <td className="border-b border-neutral-100 px-3 py-2 font-medium">{e.name}{e.nameLocal && <span className="ml-2 text-neutral-500">{e.nameLocal}</span>}</td>
              <td className="border-b border-neutral-100 px-3 py-2">{tr(e.role)}</td>
              <td className="border-b border-neutral-100 px-3 py-2">{e.userCount}</td>
              <td className="border-b border-neutral-100 px-3 py-2 text-neutral-500">{tr("{date} by {name}", { date: new Date(e.createdAt).toLocaleDateString(locale), name: e.createdBy })}</td>
              <td className="border-b border-neutral-100 px-3 py-2 text-right">
                {e.id === me?.entity.id ? <span className="text-xs text-neutral-500">{tr("working here")}</span> : (
                  <button type="button" onClick={() => void switchEntity(e.id)} className="rounded border border-neutral-300 px-2 py-1 text-xs">{tr("Switch to it")}</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
