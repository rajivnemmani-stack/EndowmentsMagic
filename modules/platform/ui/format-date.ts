/**
 * Dates as people read them. `day` is a YYYY-MM-DD business date, `iso` a timestamp. `locale` is the
 * screen language (useI18n().locale); India English when left out.
 */
const at = (day: string) => new Date(`${day}T00:00:00`);

/** "1 Dec 2026" */
export const formatDay = (day: string, locale = "en-IN") => at(day).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" });

/** "1 Dec" */
export const formatDayShort = (day: string, locale = "en-IN") => at(day).toLocaleDateString(locale, { day: "numeric", month: "short" });

/** "1 Dec 2026, 3:05 pm" */
export const formatDateTime = (iso: string, locale = "en-IN") => new Date(iso).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
