"use client";
/**
 * Getting things out to WhatsApp / email with zero setup.
 *
 * - shareFile(): on phones (and Chrome/Edge on Windows) opens the system share sheet, where
 *   WhatsApp is one tap — the actual file (CSV/PDF) is attached.
 * - whatsappText(): opens WhatsApp (app or web) with a ready-typed message; the user picks the chat.
 * - emailText(): opens the mail app with subject + body filled in.
 *
 * Fully automatic sending (no human tap) needs the WhatsApp Business Cloud API and a verified
 * Meta business account — see README "WhatsApp". These helpers keep working alongside that.
 */

export function downloadFile(name: string, content: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Try to share a real file through the OS share sheet. Returns false if the device can't. */
export async function shareFile(name: string, content: BlobPart, type: string, text: string): Promise<boolean> {
  const file = new File([content], name, { type });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (!nav.share || !nav.canShare?.({ files: [file] })) return false;
  try {
    await nav.share({ files: [file], title: name, text });
    return true;
  } catch (e) {
    // user closed the sheet: that's an answer, not a failure
    return e instanceof DOMException && e.name === "AbortError";
  }
}

/** Opens WhatsApp with the message typed in; the user picks who to send it to. Optional phone (digits, with country code). */
export function whatsappText(text: string, phone?: string) {
  const to = phone ? phone.replace(/\D/g, "").replace(/^(\d{10})$/, "91$1") : "";
  window.open(`https://wa.me/${to}?text=${encodeURIComponent(text)}`, "_blank", "noopener");
}

export function emailText(subject: string, body: string, to = "") {
  window.location.href = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** RFC-4180 CSV with a BOM so Excel opens Telugu text correctly. */
export function toCsv(header: string[], rows: (string | number | null | undefined)[][]): string {
  const esc = (v: string | number | null | undefined) => {
    const s = v == null ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + [header, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
}

/** Plain-text table for a WhatsApp message (keeps it short: WhatsApp shows ~4k chars comfortably). */
export function textTable(title: string, lines: string[], footer?: string, max = 40, moreText?: (n: number) => string): string {
  const shown = lines.slice(0, max);
  const more = lines.length > max ? `\n${moreText ? moreText(lines.length - max) : `…and ${lines.length - max} more (see attached file)`}` : "";
  return [`*${title}*`, "", ...shown, more, footer ? `\n${footer}` : ""].filter((l) => l !== "").join("\n");
}
