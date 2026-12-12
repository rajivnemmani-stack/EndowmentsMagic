import { msg } from "@/modules/platform/client";

/**
 * The kind of business decides which app a person gets: the screens in the menu, the screens they
 * may open, and the words on them. Every screen asks here instead of checking plans, modules or
 * org types itself, so the two apps can't drift into each other one "if temple" at a time.
 *
 *   temple  makes its products from materials: monthly projections, recipes, production,
 *           counter sales, donations, the EO's approvals, full books
 *   trade   buys finished goods and sells them on credit: bills, customers and their prices,
 *           dues and reminders, stock bought, WhatsApp
 */
export type BusinessKind = "temple" | "trade";

/** From the modules switched on for the business: customer bills without production planning = trade. */
export function businessKind(modules: readonly string[]): BusinessKind {
  return modules.includes("billing") && !modules.includes("projections") ? "trade" : "temple";
}

/**
 * Words that differ by kind of business, in one table. Screens show `words.x` (already through
 * tr()); add a row here rather than writing a condition in a screen.
 */
const WORDS = {
  /** Setup: the list of what is sold */
  productsTab: { temple: msg("Finished Goods"), trade: msg("Products") },
  productsHint: {
    temple: msg("What you make and sell (laddu, pulihora…). These appear on projection sheets and in daily sales."),
    trade: msg("What you sell. Set each one's price under Prices; a customer group can have its own prices."),
  },
  /** Setup: what "inactive" means for a product */
  inactiveHint: {
    temple: msg("Inactive items disappear from new sheets and forms; past months keep them."),
    trade: msg("An inactive product can't go on new bills; past bills keep it."),
  },
  /** Stock: the products tab */
  stockProductsTab: { temple: msg("Finished Goods"), trade: msg("Products") },
  /** Purchases: the vendor list's footnote */
  vendorsNote: {
    temple: msg("Which vendor usually supplies a material (and at what price) is set on the material itself, in Masters → Raw / Packing Materials."),
    trade: msg("Record what you buy from a vendor in Stock bought."),
  },
  /** printed purchase receipt */
  receiptTitle: { temple: msg("Material receipt"), trade: msg("Purchase receipt") },
  receivedBy: { temple: msg("Received by (store)"), trade: msg("Received by") },
  /** Users */
  usersLead: {
    temple: msg("Showing people and roles of {name}. Each temple / entity has its own users' access and roles."),
    trade: msg("Showing people and roles of {name}."),
  },
  canWorkHere: { temple: msg("Can work in this temple"), trade: msg("Can work in this business") },
  canWorkHereHint: { temple: msg("Untick to remove their access here (their other temples are not affected)"), trade: msg("Untick to remove their access here") },
  existingUserHint: { temple: msg("Someone who already has a login at another temple"), trade: msg("Someone who already has a login elsewhere") },
  addExistingLead: {
    temple: msg("Give a person who already signs in at another temple (e.g. the EO) access to this one. They keep the same username and password."),
    trade: msg("Give a person who already signs in elsewhere access to this business. They keep the same username and password."),
  },
} as const satisfies Record<string, Record<BusinessKind, string>>;

export type WordKey = keyof typeof WORDS;

/** The untranslated words for one kind of business (pass each through tr()). */
export function wordsFor(kind: BusinessKind): Record<WordKey, string> {
  return Object.fromEntries(Object.entries(WORDS).map(([k, v]) => [k, v[kind]])) as Record<WordKey, string>;
}
