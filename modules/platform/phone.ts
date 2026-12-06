/**
 * Phone numbers as WhatsApp and Indian users write them: "+91 98480 12345", "098480-12345",
 * "919848012345". Matching uses the last 10 digits; sending uses the full international form.
 */
const digits = (s: string) => s.replace(/\D/g, "");

/** The part that identifies a person: last 10 digits ("" if too short). */
export function phoneKey(s: string | null | undefined): string {
  const d = digits(s ?? "");
  return d.length >= 10 ? d.slice(-10) : "";
}

/** International form without "+", as WhatsApp wants it; Indian 10-digit numbers get 91. */
export function phoneE164(s: string | null | undefined, defaultCountry = "91"): string {
  const d = digits(s ?? "").replace(/^0+/, "");
  if (d.length === 10) return `${defaultCountry}${d}`;
  return d;
}
