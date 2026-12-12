"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useLayoutEffect, useRef, useState } from "react";
import { useBusiness, useSession } from "@/modules/identity/client";
import { fillNodes, useI18n, type OrgDTO } from "@/modules/platform/client";
import { ApprovalBell } from "./ApprovalBell";
import { activeGroup, currentLink, visibleMenu, type MenuGroup } from "./menu";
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
    <header className="relative flex h-14 shrink-0 items-center gap-2 px-3 text-white sm:gap-3 sm:px-4 print:hidden" style={{ background: bg }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {org?.logoUrl && <img src={org.logoUrl} alt="" className="hidden h-9 w-9 shrink-0 rounded-full bg-white p-0.5 sm:block" />}
      <div className="min-w-0 max-w-[16rem] shrink leading-tight">
        {preview ? <div className="truncate font-semibold">{name}</div> : <EntitySwitcher name={name} />}
        <div className="truncate text-xs text-white/80">
          {preview ? (title ?? t("appTitle")) : <Suspense fallback={title ?? t("appTitle")}><ScreenTitle title={title} /></Suspense>}
        </div>
      </div>
      {preview ? (
        <div className="flex-1" />
      ) : (
        <Suspense fallback={<div className="flex-1" />}>
          <MainMenu />
        </Suspense>
      )}
      <div className="flex shrink-0 items-center gap-2 text-sm sm:gap-3">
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

/**
 * The line under the business name: where you are. For a trader it is the menu entry being shown
 * (Home, Customers, Users…), so it always matches the highlighted menu; a temple keeps the page's
 * own title (which its settings can rename).
 */
function ScreenTitle({ title }: { title?: string }) {
  const { t } = useI18n();
  const { viewer } = useSession();
  const { trade } = useBusiness();
  const path = usePathname() ?? "";
  const sp = useSearchParams();
  const link = trade ? currentLink(visibleMenu(viewer), path, `${path}${sp.size ? `?${sp}` : ""}`) : undefined;
  return <>{link ? t(link.label) : (title ?? t("appTitle"))}</>;
}

/**
 * Grouped main menu: a plain link when a group has one screen, otherwise a drop-down. When the
 * menu doesn't fit across (a phone, a narrow window, longer Telugu words) it folds into one
 * "Menu" button that opens the whole list.
 */
function MainMenu() {
  const { t } = useI18n();
  const { viewer } = useSession();
  const path = usePathname() ?? "";
  const sp = useSearchParams();
  const here = `${path}${sp.size ? `?${sp}` : ""}`;
  const groups = visibleMenu(viewer);
  const current = activeGroup(groups, path, here);
  const box = useRef<HTMLDivElement>(null);
  const nav = useRef<HTMLElement>(null);
  const [compact, setCompact] = useState(false);
  useLayoutEffect(() => {
    const measure = () => {
      if (box.current && nav.current) setCompact(nav.current.scrollWidth > box.current.clientWidth + 1);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (box.current) ro.observe(box.current);
    if (nav.current) ro.observe(nav.current);
    return () => ro.disconnect();
  }, [groups.length]);
  return (
    <>
      {/* folded: the menu button leads the header, before the business name */}
      {compact && (
        <div className="order-first -ml-1 shrink-0">
          <CompactMenu groups={groups} here={here} current={current} />
        </div>
      )}
      {/* clipped while folded: the hidden copy must not widen the page (open drop-downs need it unclipped) */}
      <div ref={box} className={`relative flex h-full min-w-0 flex-1 items-center ${compact ? "overflow-hidden" : ""}`}>
      {/* always rendered (hidden when folded) so its natural width can be measured */}
      <nav ref={nav} aria-label={t("navMenu")} aria-hidden={compact || undefined}
        className={`flex items-center gap-0.5 text-sm ${compact ? "pointer-events-none invisible absolute left-0" : "ml-2"}`}>
        {groups.map((g) => {
          const active = g === current;
          const cls = `whitespace-nowrap rounded px-2.5 py-1 ${active ? "bg-white/20 font-semibold" : "text-white/85 hover:bg-white/10"}`;
          // a group left with one link (others switched off) is that link, under its own name
          if (g.links.length === 1)
            return (
              <Link key={g.label} href={g.links[0].href} aria-current={active ? "page" : undefined} className={cls} data-testid={compact ? undefined : `nav-${g.label}`} tabIndex={compact ? -1 : undefined}>
                {t(g.links[0].label)}
              </Link>
            );
          return <MenuDropdown key={g.label} group={g} className={cls} active={active} here={here} hidden={compact} />;
        })}
      </nav>
      </div>
    </>
  );
}

/** The whole menu behind one button, for small screens. */
function CompactMenu({ groups, here, current }: { groups: MenuGroup[]; here: string; current: MenuGroup | undefined }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  return (
    <div ref={ref}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} data-testid="nav-compact"
        className="flex items-center gap-1.5 rounded px-2 py-1 text-sm hover:bg-white/10" aria-label={t("navMenu")}>
        <span aria-hidden className="text-lg leading-none">☰</span>
        <span className="hidden sm:inline">{t("navMenu")}</span>
      </button>
      {open && (
        <div role="menu" className="fixed inset-x-0 top-14 z-50 max-h-[calc(100dvh-3.5rem)] overflow-auto border-b border-neutral-200 bg-white px-2 py-2 text-sm text-neutral-800 shadow-lg">
          <div className="mx-auto grid max-w-5xl gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
            {groups.map((g) => {
              const active = g === current;
              return (
                <div key={g.label} className="py-1">
                  {g.links.length > 1 && <div className={`px-3 pb-0.5 pt-2 text-xs font-semibold uppercase tracking-wide ${active ? "text-brand" : "text-neutral-400"}`}>{t(g.label)}</div>}
                  {g.links.map((l) => {
                    const current = here === l.href || (!l.href.includes("?") && here.split("?")[0] === l.href);
                    return (
                      <Link key={l.href} role="menuitem" href={l.href} onClick={close} aria-current={current ? "page" : undefined} data-testid={`navc-${l.label}`}
                        className={`block rounded px-3 py-2 hover:bg-orange-50 ${current ? "bg-orange-50 font-semibold text-brand" : ""}`}>
                        {t(l.label)}
                      </Link>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function MenuDropdown({ group, className, active, here, hidden }: { group: MenuGroup; className: string; active: boolean; here: string; hidden: boolean }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} aria-current={active ? "page" : undefined}
        className={`${className} flex items-center gap-1`} data-testid={hidden ? undefined : `nav-${group.label}`} tabIndex={hidden ? -1 : undefined}>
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

/**
 * The entity name; a drop-down to switch when the person works in more than one entity, or in
 * more than one business (platform operators, shared staff).
 */
function EntitySwitcher({ name }: { name: string }) {
  const { me, switchEntity } = useSession();
  const { tr } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  const entities = (me?.entities.length ?? 0) > 1;
  const businesses = (me?.tenants.length ?? 0) > 1;
  if (!entities && !businesses) return <div className="truncate font-semibold" data-testid="org-name">{name}</div>;
  const row = "flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-neutral-50 disabled:bg-orange-50 disabled:font-semibold";
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} data-testid="entity-switcher"
        title={businesses ? tr("Switch business") : tr("Switch temple / entity")} className="flex max-w-full items-center gap-1 truncate rounded font-semibold hover:bg-white/10">
        <span className="truncate" data-testid="org-name">{name}</span>
        <span aria-hidden className="text-xs">▾</span>
      </button>
      {open && (
        <div role="menu" className="absolute left-0 top-7 z-50 w-[min(20rem,calc(100vw-1.5rem))] overflow-hidden rounded-md border border-neutral-200 bg-white text-sm text-neutral-800 shadow-lg">
          {businesses && (
            <div data-testid="business-switcher">
              <div className="border-b border-neutral-100 px-3 py-2 text-xs text-neutral-500">{tr("Work in another business")}</div>
              {me!.tenants.map((t) => (
                <button key={t.id} type="button" role="menuitem" disabled={t.id === me!.tenant.id} onClick={() => void switchEntity(t.entityId)} className={row}>
                  <span className="truncate">{t.name}</span>
                  {t.id === me!.tenant.id && <span className="shrink-0 text-xs text-neutral-500">{tr("working here")}</span>}
                </button>
              ))}
            </div>
          )}
          {entities && (
            <div className={businesses ? "border-t border-neutral-200" : ""}>
              <div className="border-b border-neutral-100 px-3 py-2 text-xs text-neutral-500">{businesses ? tr("Entities of {name}", { name: me!.tenant.name }) : tr("Work in another temple / entity")}</div>
              {me!.entities.map((e) => (
                <button key={e.id} type="button" role="menuitem" disabled={e.id === me!.entity.id} onClick={() => void switchEntity(e.id)} className={row}>
                  <span className="truncate">{tr(e.name)}</span>
                  <span className="shrink-0 text-xs text-neutral-500">{tr(e.role)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function UserMenu() {
  const { me, logout, switchTo } = useSession();
  const { tr } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  if (!me) return null;
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} data-testid="user-menu"
        className="flex items-center gap-2 rounded-full bg-white/15 py-1 pl-1 pr-2 text-xs hover:bg-white/25 sm:pl-3" aria-label={me.displayName}>
        <span aria-hidden className="flex h-6 w-6 items-center justify-center rounded-full bg-white/25 font-semibold sm:hidden">{me.displayName.slice(0, 1).toUpperCase()}</span>
        <span className="hidden max-w-[9rem] truncate font-semibold sm:inline">{me.displayName}</span>
        <span className="hidden text-white/75 lg:inline">{tr(me.entity.role)}</span>
        <span aria-hidden>▾</span>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-9 z-50 w-[min(18rem,calc(100vw-1.5rem))] overflow-hidden rounded-md border border-neutral-200 bg-white text-sm text-neutral-800 shadow-lg">
          <div className="border-b border-neutral-100 px-3 py-2 text-xs text-neutral-500">
            {fillNodes(tr("Signed in as {name}"), { name: <b className="text-neutral-800">{me.username}</b> })}
            {!me.authRequired && !me.viaSession && <span> {tr("(default — sign-in not required in this test setup)")}</span>}
          </div>
          <Link role="menuitem" href="/account" className="block px-3 py-2 hover:bg-neutral-50" onClick={() => setOpen(false)}>
            {tr("My account & password")}
          </Link>
          {!me.authRequired && me.switchable && (
            <div className="border-t border-neutral-100 py-1" data-testid="switch-user">
              <div className="px-3 py-1 text-xs uppercase tracking-wide text-neutral-400">{tr("Test as another user")}</div>
              {me.switchable.map((u) => (
                <button key={u.username} type="button" role="menuitem" disabled={u.username === me.username}
                  onClick={() => void switchTo(u.username)}
                  className="flex w-full items-center justify-between px-3 py-1.5 text-left hover:bg-neutral-50 disabled:font-semibold disabled:text-brand">
                  <span>{u.displayName}</span>
                  <span className="text-xs text-neutral-500">{tr(u.role)}</span>
                </button>
              ))}
            </div>
          )}
          {(me.authRequired || me.viaSession) && (
            <button type="button" role="menuitem" onClick={() => void logout()} className="block w-full border-t border-neutral-100 px-3 py-2 text-left text-red-700 hover:bg-red-50">
              {tr("Sign out")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
