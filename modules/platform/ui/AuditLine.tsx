"use client";
import { Fragment, type ReactNode } from "react";
import { useI18n } from "./i18n";

const when = (iso: string, locale: string) =>
  new Date(iso).toLocaleString(locale, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

/** A translated sentence with the person's name in bold: "Added by {by} on {date}". */
function sentence(template: string, by: string, date: string): ReactNode {
  return template.split(/(\{by\})/).map((part, i) => <Fragment key={i}>{part === "{by}" ? <b>{by}</b> : part.replace("{date}", date)}</Fragment>);
}

/** "Last changed by X on <date>" (and who created it, when different) for master records. */
export function AuditLine({ updatedBy, updatedAt, createdBy, createdAt, className = "" }: {
  updatedBy: string;
  updatedAt: string;
  createdBy?: string | null;
  createdAt?: string;
  className?: string;
}) {
  const { tr, locale } = useI18n();
  const sameAsCreated = createdAt && Math.abs(new Date(updatedAt).getTime() - new Date(createdAt).getTime()) < 2000;
  return (
    <span className={className} data-testid="audit-line">
      {sentence(tr(sameAsCreated ? "Added by {by} on {date}" : "Last changed by {by} on {date}"), updatedBy, when(updatedAt, locale))}
      {!sameAsCreated && createdBy && createdAt && <> · {sentence(tr("added by {by} on {date}"), createdBy, when(createdAt, locale))}</>}
    </span>
  );
}
