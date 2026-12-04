"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useI18n, type MsgKey } from "@/lib/i18n";
import type { OrgDTO } from "@/lib/types";

const NAV: { href: string; key: MsgKey }[] = [
  { href: "/projections", key: "navProjections" },
  { href: "/items", key: "navItems" },
  { href: "/settings", key: "navSettings" },
];

/** Org-branded header shared by every screen: logo, name, module title, nav, language toggle. */
export function AppHeader({ org, title }: { org: OrgDTO | null; title?: string }) {
  const { t, lang, setLang, localLanguage, langName } = useI18n();
  const path = usePathname();
  const name = org ? (lang !== "en" && org.nameLocal ? org.nameLocal : org.name) : "";
  const bg = org?.bannerUrl
    ? `linear-gradient(90deg, rgba(0,0,0,.55), rgba(0,0,0,.2)), url(${org.bannerUrl}) center/cover`
    : org?.brandColor
      ? org.brandColor
      : "linear-gradient(90deg, #7c2d12, #c2410c)";
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 px-4 text-white" style={{ background: bg }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {org?.logoUrl && <img src={org.logoUrl} alt="" className="h-9 w-9 rounded-full bg-white p-0.5" />}
      <div className="min-w-0 leading-tight">
        <div className="truncate font-semibold" data-testid="org-name">{name}</div>
        <div className="truncate text-xs text-white/80">{title ?? t("appTitle")}</div>
      </div>
      <nav className="ml-6 flex items-center gap-1 text-sm">
        {NAV.map((n) => {
          const active = path?.startsWith(n.href);
          return (
            <Link key={n.href} href={n.href}
              className={`rounded px-3 py-1 ${active ? "bg-white/20 font-semibold" : "text-white/85 hover:bg-white/10"}`}>
              {t(n.key)}
            </Link>
          );
        })}
      </nav>
      <div className="ml-auto flex items-center gap-3 text-sm">
        {localLanguage && (
          <button type="button" data-testid="lang-toggle"
            onClick={() => setLang(lang === "en" ? localLanguage : "en")}
            className="rounded border border-white/40 px-2 py-0.5 hover:bg-white/10">
            {langName(lang === "en" ? localLanguage : "en")}
          </button>
        )}
        <span className="rounded-full bg-white/15 px-3 py-1 text-xs">EO</span>
      </div>
    </header>
  );
}
