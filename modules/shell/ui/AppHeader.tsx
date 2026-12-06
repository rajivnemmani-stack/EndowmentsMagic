"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useRef, useState } from "react";
import { useSession } from "@/modules/identity/client";
import { useI18n, type OrgDTO } from "@/modules/platform/client";
import { ApprovalBell } from "./ApprovalBell";
import { visibleMenu, type MenuGroup } from "./menu";
import { useDismiss } from "./useDismiss";

/**
 * Header shared by every screen: the entity's logo and name (switcher), the screen title, the
 * grouped main menu, language toggle and user menu. Branding comes from the session; Settings
 * passes `org` + `preview` to show unsaved changes without a working menu.
 */
export function AppHeader({ title, org: override, preview = false }: { title?: string; org?: OrgDTO; preview?: boolean }) {
  const { t, lang, setLang, localLanguage, langName } = useI18n();
  const { me } = useSession();
  const org = override ?? me?.org ?? null;
  const name = org ? (lang !== "en" && org.nameLocal ? org.nameLocal : org.name) : "";
  const bg = org?.bannerUrl
    ? `linear-gradient(90deg, rgba(0,0,0,.55), rgba(0,0,0,.2)), url(${org.bannerUrl}) center/cover`
    : org?.brandColor
      ? org.brandColor
      : "linear-gradient(90deg, #7c2d12, #c2410c)";
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 px-4 text-white print:hidden" style={{ background: bg }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {org?.logoUrl && <img src={org.logoUrl} alt="" className="h-9 w-9 rounded-full bg-white p-0.5" />}
      <div className="min-w-0 max-w-[16rem] leading-tight">
        {preview ? <div className="truncate font-semibold">{name}</div> : <EntitySwitcher name={name} />}
        <div className="truncate text-xs text-white/80">{title ?? t("appTitle")}</div>
      </div>
      {!preview && (
        <Suspense fallback={null}>
          <MainMenu />
        </Suspense>
      )}
      <div className="ml-auto flex shrink-0 items-center gap-3 text-sm">
        {localLanguage && (
          <button type="button" data-testid="lang-toggle"
            onClick={() => setLang(lang === "en" ? localLanguage : "en")}
            className="rounded border border-white/40 px-2 py-0.5 hover:bg-white/10">
            {langName(lang === "en" ? localLanguage : "en")}
          </button>
        )}
        {!preview && <ApprovalBell />}
        {!preview && <UserMenu />}
      </div>
    </header>
  );
}

/** Grouped main menu: a plain link when a group has one screen, otherwise a drop-down. */
function MainMenu() {
  const { t } = useI18n();
  const { can } = useSession();
  const path = usePathname() ?? "";
  const sp = useSearchParams();
  const here = `${path}${sp.size ? `?${sp}` : ""}`;
  const groups = visibleMenu(can);
  return (
    <nav className="ml-4 flex min-w-0 items-center gap-0.5 text-sm" aria-label={t("navMenu")}>
      {groups.map((g) => {
        const active = g.paths.some((p) => path.startsWith(p));
        const cls = `whitespace-nowrap rounded px-2.5 py-1 ${active ? "bg-white/20 font-semibold" : "text-white/85 hover:bg-white/10"}`;
        if (g.links.length === 1)
          return (
            <Link key={g.label} href={g.links[0].href} aria-current={active ? "page" : undefined} className={cls} data-testid={`nav-${g.label}`}>
              {t(g.label)}
            </Link>
          );
        return <MenuDropdown key={g.label} group={g} className={cls} active={active} here={here} />;
      })}
    </nav>
  );
}

function MenuDropdown({ group, className, active, here }: { group: MenuGroup; className: string; active: boolean; here: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} aria-current={active ? "page" : undefined}
        className={`${className} flex items-center gap-1`} data-testid={`nav-${group.label}`}>
        {t(group.label)} <span aria-hidden className="text-xs">▾</span>
      </button>
      {open && (
        <div role="menu" className="absolute left-0 top-8 z-50 min-w-56 overflow-hidden rounded-md border border-neutral-200 bg-white py-1 text-sm text-neutral-800 shadow-lg">
          {group.links.map((l) => {
            const current = here === l.href || (!l.href.includes("?") && here.split("?")[0] === l.href);
            return (
              <Link key={l.href} role="menuitem" href={l.href} onClick={close} aria-current={current ? "page" : undefined}
                className={`block px-4 py-2 hover:bg-orange-50 ${current ? "bg-orange-50 font-semibold text-brand" : ""}`}>
                {t(l.label)}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** The entity name; a drop-down to switch when the person works in more than one. */
function EntitySwitcher({ name }: { name: string }) {
  const { me, switchEntity } = useSession();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  const many = (me?.entities.length ?? 0) > 1;
  if (!many) return <div className="truncate font-semibold" data-testid="org-name">{name}</div>;
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} data-testid="entity-switcher"
        title="Switch temple / entity" className="flex max-w-full items-center gap-1 truncate rounded font-semibold hover:bg-white/10">
        <span className="truncate" data-testid="org-name">{name}</span>
        <span aria-hidden className="text-xs">▾</span>
      </button>
      {open && (
        <div role="menu" className="absolute left-0 top-7 z-50 w-80 overflow-hidden rounded-md border border-neutral-200 bg-white text-sm text-neutral-800 shadow-lg">
          <div className="border-b border-neutral-100 px-3 py-2 text-xs text-neutral-500">Work in another temple / entity</div>
          {me!.entities.map((e) => (
            <button key={e.id} type="button" role="menuitem" disabled={e.id === me!.entity.id}
              onClick={() => void switchEntity(e.id)}
              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-neutral-50 disabled:bg-orange-50 disabled:font-semibold">
              <span className="truncate">{e.name}</span>
              <span className="shrink-0 text-xs text-neutral-500">{e.role}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function UserMenu() {
  const { me, logout, switchTo } = useSession();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  if (!me) return null;
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} data-testid="user-menu"
        className="flex items-center gap-2 rounded-full bg-white/15 py-1 pl-3 pr-2 text-xs hover:bg-white/25">
        <span className="font-semibold">{me.displayName}</span>
        <span className="text-white/75">{me.entity.role}</span>
        <span aria-hidden>▾</span>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-9 z-50 w-72 overflow-hidden rounded-md border border-neutral-200 bg-white text-sm text-neutral-800 shadow-lg">
          <div className="border-b border-neutral-100 px-3 py-2 text-xs text-neutral-500">
            Signed in as <b className="text-neutral-800">{me.username}</b>
            {!me.authRequired && !me.viaSession && <span> (default — sign-in not required in this test setup)</span>}
          </div>
          <Link role="menuitem" href="/account" className="block px-3 py-2 hover:bg-neutral-50" onClick={() => setOpen(false)}>
            My account &amp; password
          </Link>
          {!me.authRequired && me.switchable && (
            <div className="border-t border-neutral-100 py-1" data-testid="switch-user">
              <div className="px-3 py-1 text-xs uppercase tracking-wide text-neutral-400">Test as another user</div>
              {me.switchable.map((u) => (
                <button key={u.username} type="button" role="menuitem" disabled={u.username === me.username}
                  onClick={() => void switchTo(u.username)}
                  className="flex w-full items-center justify-between px-3 py-1.5 text-left hover:bg-neutral-50 disabled:font-semibold disabled:text-brand">
                  <span>{u.displayName}</span>
                  <span className="text-xs text-neutral-500">{u.role}</span>
                </button>
              ))}
            </div>
          )}
          {(me.authRequired || me.viaSession) && (
            <button type="button" role="menuitem" onClick={() => void logout()} className="block w-full border-t border-neutral-100 px-3 py-2 text-left text-red-700 hover:bg-red-50">
              Sign out
            </button>
          )}
        </div>
      )}
    </div>
  );
}
