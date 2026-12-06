/** Dates as people read them (India English). `day` is a YYYY-MM-DD business date, `iso` a timestamp. */
const at = (day: string) => new Date(`${day}T00:00:00`);

/** "1 Dec 2026" */
export const formatDay = (day: string) => at(day).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

/** "1 Dec" */
export const formatDayShort = (day: string) => at(day).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

/** "1 Dec 2026, 3:05 pm" */
export const formatDateTime = (iso: string) => new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
