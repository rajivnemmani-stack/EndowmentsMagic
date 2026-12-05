"use client";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

/** "Last changed by X on <date>" (and who created it, when different) for master records. */
export function AuditLine({ updatedBy, updatedAt, createdBy, createdAt, className = "" }: {
  updatedBy: string;
  updatedAt: string;
  createdBy?: string | null;
  createdAt?: string;
  className?: string;
}) {
  const sameAsCreated = createdAt && Math.abs(new Date(updatedAt).getTime() - new Date(createdAt).getTime()) < 2000;
  return (
    <span className={className} data-testid="audit-line">
      {sameAsCreated ? "Added" : "Last changed"} by <b>{updatedBy}</b> on {when(updatedAt)}
      {!sameAsCreated && createdBy && createdAt && <> · added by {createdBy} on {when(createdAt)}</>}
    </span>
  );
}
