"use client";
import { useCallback, type ReactNode } from "react";
import { formatDay, useI18n } from "@/modules/platform/client";

type Named = { code?: string; name: string; nameLocal: string | null };

/** Account names in the chosen language: the entity's own local name first, else the built-in translation. */
export function useAccountName(accounts: Named[]) {
  const { tr, lang } = useI18n();
  return useCallback(
    (name: string, code?: string) => {
      if (lang === "en") return name;
      const a = accounts.find((x) => (code ? x.code === code : x.name === name)) ?? accounts.find((x) => x.name === name);
      return a?.nameLocal ?? tr(name);
    },
    [accounts, lang, tr],
  );
}

const AUTO = /^(Prasadam sales of |Goods received |Donation in kind |Reversal of |Materials used in production|Materials issued|Expired stock written off|Stock count correction)/;
/** Dues (payments module): the wording around the description is translated, the description itself never. */
const SETTLED = /^(Paid|Received) against (\S+)(?: \(bill (.+)\))?: ([\s\S]*)$/;
const BILLED = /^([\s\S]*?)(?: \(bill (.+)\))? — due (\d{4}-\d{2}-\d{2})$/;

/** Narrations made by the system are translated; ones a person typed stay as written. */
export function useNarration(accounts: Named[]) {
  const { tr, lang } = useI18n();
  const accName = useAccountName(accounts);
  return useCallback(
    (text: string) => {
      if (lang === "en") return text;
      if (AUTO.test(text)) return tr(text);
      const paid = SETTLED.exec(text);
      if (paid) {
        const [, way, no, bill, what] = paid;
        const vars = { no, bill: bill ?? "", what };
        if (way === "Paid") return bill ? tr("Paid against {no} (bill {bill}): {what}", vars) : tr("Paid against {no}: {what}", vars);
        return bill ? tr("Received against {no} (bill {bill}): {what}", vars) : tr("Received against {no}: {what}", vars);
      }
      const billed = BILLED.exec(text);
      if (billed) {
        const [, what, no, date] = billed;
        return no ? tr("{what} (bill {no}) — due {date}", { what, no, date }) : tr("{what} — due {date}", { what, date });
      }
      const parts = text.split(" → ");
      if (parts.length === 2 && parts.every((p) => accounts.some((a) => a.name === p))) return parts.map((p) => accName(p)).join(" → ");
      return text;
    },
    [accounts, accName, lang, tr],
  );
}

export function AccountName({ name, code, accounts }: { name: string; code?: string; accounts: Named[] }): ReactNode {
  return useAccountName(accounts)(name, code);
}
export function Narration({ text, accounts }: { text: string; accounts: Named[] }): ReactNode {
  return useNarration(accounts)(text);
}
export function LocalDate({ day, style }: { day: string; style: "short" | "print" }): ReactNode {
  const { locale } = useI18n();
  return style === "print" ? new Date(`${day}T00:00:00`).toLocaleDateString(locale, { day: "2-digit", month: "short", year: "numeric" }) : formatDay(day, locale);
}
