"use client";
import { useState } from "react";
import { AppHeader } from "@/modules/shell/client";
import { useBusiness, useSession } from "@/modules/identity/client";
import { type MsgKey, type OrgDTO, type OrgType, useI18n } from "@/modules/platform/client";
import { api, useMasters } from "@/modules/catalog/client";

const TYPES: OrgType[] = ["temple", "retail", "restaurant", "manufacturing", "other"];
/** Indian languages offered as the second language (UI chrome is translated for te so far; names work for all). */
const LANGS = ["te", "hi", "ta", "kn", "ml", "mr"];

export function SettingsScreen() {
  const { data, error } = useMasters();
  const { tr } = useI18n();
  if (error) return <div role="alert" className="p-8 text-red-700">{tr("Could not load: {error}", { error: tr(error) })}</div>;
  return <div className="min-h-0 flex-1 overflow-auto bg-neutral-50">{data ? <OrgForm key={data.org.id} org={data.org} /> : null}</div>;
}

function OrgForm({ org }: { org: OrgDTO }) {
  const { t, tr, langName, configure } = useI18n();
  const { refresh } = useSession();
  // the title of the monthly projections screen is a temple's; a trader has no such screen
  const { trade } = useBusiness();
  const [f, setF] = useState({
    name: org.name,
    nameLocal: org.nameLocal ?? "",
    orgType: org.orgType,
    localLanguage: org.localLanguage ?? "",
    logoUrl: org.logoUrl ?? "",
    bannerUrl: org.bannerUrl ?? "",
    brandColor: org.brandColor ?? "",
    titleEn: org.labels.appTitle?.en ?? "",
    titleLocal: (org.localLanguage && org.labels.appTitle?.[org.localLanguage]) || "",
  });
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setStatus(null);
    try {
      const appTitle: Record<string, string> = {};
      if (f.titleEn.trim()) appTitle.en = f.titleEn.trim();
      if (f.localLanguage && f.titleLocal.trim()) appTitle[f.localLanguage] = f.titleLocal.trim();
      const { org: saved } = await api<{ org: OrgDTO }>("/api/org", "PUT", {
        name: f.name,
        nameLocal: f.nameLocal || null,
        orgType: f.orgType,
        localLanguage: f.localLanguage || null,
        logoUrl: f.logoUrl || null,
        bannerUrl: f.bannerUrl || null,
        brandColor: f.brandColor || null,
        labels: { ...org.labels, appTitle },
      });
      configure({ org: saved });
      await refresh(); // the header shows the new name / logo at once
      setStatus({ ok: true, text: t("saved") });
    } catch (e2) {
      setStatus({ ok: false, text: tr(e2 instanceof Error ? e2.message : String(e2)) });
    } finally {
      setBusy(false);
    }
  }

  const field = "w-full rounded border border-neutral-300 px-2 py-1.5 text-sm focus:border-brand focus:outline-none";
  const L = f.localLanguage ? langName(f.localLanguage) : null;

  return (
    <form onSubmit={save} className="mx-auto max-w-3xl space-y-6 p-6" data-testid="settings-form">
      <section className="space-y-4 rounded-lg border border-neutral-200 bg-white p-5">
        <h2 className="font-semibold">{t("orgProfile")}</h2>
        <div className="grid grid-cols-2 gap-4">
          <Label k={`${t("orgName")} *`}>
            <input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={field} name="orgName" />
          </Label>
          <Label k={t("orgNameLocal")}>
            <input value={f.nameLocal} onChange={(e) => setF({ ...f, nameLocal: e.target.value })} className={field} name="orgNameLocal" />
          </Label>
          <Label k={t("orgType")}>
            <select value={f.orgType} onChange={(e) => setF({ ...f, orgType: e.target.value as OrgType })} className={field} name="orgType">
              {TYPES.map((x) => (
                <option key={x} value={x}>{t(`type_${x}` as MsgKey)}</option>
              ))}
            </select>
          </Label>
          <Label k={t("localLanguage")}>
            <select value={f.localLanguage} onChange={(e) => setF({ ...f, localLanguage: e.target.value })} className={field} name="localLanguage">
              <option value="">{t("englishOnly")}</option>
              {LANGS.map((l) => (
                <option key={l} value={l}>{langName(l)}</option>
              ))}
            </select>
          </Label>
        </div>
      </section>

      {!trade && <section className="space-y-4 rounded-lg border border-neutral-200 bg-white p-5">
        <h2 className="font-semibold">{t("wording")}</h2>
        <div className="grid grid-cols-2 gap-4">
          <Label k={t("moduleTitle")} hint={tr("e.g. Prasadam Projections")}>
            <input value={f.titleEn} onChange={(e) => setF({ ...f, titleEn: e.target.value })} className={field} name="titleEn" placeholder={tr("Sales Projections")} />
          </Label>
          {L && (
            <Label k={t("moduleTitleLocal", { lang: L })}>
              <input value={f.titleLocal} onChange={(e) => setF({ ...f, titleLocal: e.target.value })} className={field} name="titleLocal" lang={f.localLanguage} />
            </Label>
          )}
        </div>
      </section>}

      <section className="space-y-4 rounded-lg border border-neutral-200 bg-white p-5">
        <h2 className="font-semibold">{t("branding")}</h2>
        <div className="grid grid-cols-2 gap-4">
          <Label k={t("logoUrl")}>
            <input value={f.logoUrl} onChange={(e) => setF({ ...f, logoUrl: e.target.value })} className={field} name="logoUrl" placeholder="/logo.svg" />
          </Label>
          <Label k={t("bannerUrl")}>
            <input value={f.bannerUrl} onChange={(e) => setF({ ...f, bannerUrl: e.target.value })} className={field} name="bannerUrl" placeholder="https://…" />
          </Label>
          <Label k={t("brandColor")}>
            <div className="flex items-center gap-2">
              <input type="color" value={f.brandColor || "#c2410c"} onChange={(e) => setF({ ...f, brandColor: e.target.value })} className="h-8 w-12 rounded border border-neutral-300" />
              {f.brandColor && (
                <button type="button" onClick={() => setF({ ...f, brandColor: "" })} className="text-xs text-neutral-500 hover:underline">{tr("reset")}</button>
              )}
            </div>
          </Label>
        </div>
        <div>
          <div className="mb-1 text-xs text-neutral-500">{t("preview")}</div>
          <div className="overflow-hidden rounded border border-neutral-200">
            <AppHeader
              preview
              org={{ ...org, name: f.name, nameLocal: f.nameLocal || null, logoUrl: f.logoUrl || null, bannerUrl: f.bannerUrl || null, brandColor: f.brandColor || null, localLanguage: f.localLanguage || null }}
              title={trade ? t("navHome") : f.titleEn || t("appTitle")}
            />
          </div>
        </div>
      </section>

      <div className="flex items-center gap-3">
        <button type="submit" disabled={busy} className="rounded bg-brand px-5 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50">
          {t("save")}
        </button>
        {status && (
          <span role={status.ok ? "status" : "alert"} className={`text-sm ${status.ok ? "text-emerald-700" : "text-red-700"}`}>{status.text}</span>
        )}
      </div>
    </form>
  );
}

function Label({ k, children, hint }: { k: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-neutral-600">{k}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-neutral-500">{hint}</span>}
    </label>
  );
}
