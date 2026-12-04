/**
 * Starting points per business type. A new organization gets its type's units and categories;
 * everything stays editable in Settings. Add a type here to support a new kind of business.
 */
export type OrgType = "temple" | "retail" | "restaurant" | "manufacturing" | "other";

export interface UnitSeed {
  code: string;
  name: string;
  nameLocal?: string;
  allowDecimal: boolean;
}

const COMMON_UNITS: UnitSeed[] = [
  { code: "pcs", name: "Pieces", allowDecimal: false },
  { code: "kg", name: "Kilograms", allowDecimal: true },
  { code: "ltr", name: "Litres", allowDecimal: true },
];

export interface StorageSeed {
  code: string;
  name: string;
  nameLocal?: string;
  condition: string;
}

const COMMON_STORAGES: StorageSeed[] = [
  { code: "DRY", name: "Dry store", condition: "Ambient, dry, away from sunlight" },
  { code: "COLD", name: "Cold room", condition: "2–8 °C" },
  { code: "FRZ", name: "Freezer", condition: "−18 °C or below" },
];

export interface Preset {
  units: UnitSeed[];
  /** finished-good categories */
  categories: string[];
  rawCategories: string[];
  packingCategories: string[];
  storages: StorageSeed[];
  appTitle?: string;
}

export const ORG_PRESETS: Record<OrgType, Preset> = {
  temple: {
    rawCategories: ["Grains & pulses", "Dairy", "Oils & ghee", "Sugar & jaggery", "Spices", "Dry fruits & nuts"],
    packingCategories: ["Covers & boxes", "Cups & plates", "Labels"],
    storages: [
      { code: "DRY", name: "Dry store", nameLocal: "పొడి గిడ్డంగి", condition: "Ambient, dry, away from sunlight" },
      { code: "COLD", name: "Cold room", nameLocal: "శీతల గది", condition: "2–8 °C" },
      { code: "FRZ", name: "Freezer", nameLocal: "ఫ్రీజర్", condition: "−18 °C or below" },
      { code: "PRAS", name: "Prasadam counter", nameLocal: "ప్రసాదం కౌంటర్", condition: "Ambient, covered" },
    ],
    units: [
      { code: "pcs", name: "Pieces", nameLocal: "సంఖ్య", allowDecimal: false },
      { code: "kg", name: "Kilograms", nameLocal: "కి.గ్రా.", allowDecimal: true },
      { code: "ltr", name: "Litres", nameLocal: "లీ.", allowDecimal: true },
    ],
    categories: ["Prasadam", "Seva tickets", "Publications"],
    appTitle: "Prasadam Projections",
  },
  retail: {
    units: [...COMMON_UNITS, { code: "box", name: "Boxes", allowDecimal: false }],
    categories: ["General"], rawCategories: ["General"], packingCategories: ["Packaging"], storages: COMMON_STORAGES,
  },
  restaurant: {
    units: [...COMMON_UNITS, { code: "plate", name: "Plates", allowDecimal: false }],
    categories: ["Food", "Beverages"], rawCategories: ["Vegetables", "Dairy", "Grains", "Spices"], packingCategories: ["Takeaway packaging"], storages: COMMON_STORAGES,
  },
  manufacturing: {
    units: [...COMMON_UNITS, { code: "m", name: "Metres", allowDecimal: true }],
    categories: ["General"], rawCategories: ["General"], packingCategories: ["Packaging"], storages: COMMON_STORAGES,
  },
  other: { units: COMMON_UNITS, categories: ["General"], rawCategories: ["General"], packingCategories: ["Packaging"], storages: COMMON_STORAGES },
};

/** Demo tenant for development: a temple, since that's the first customer segment. */
export const DEMO_ORG = {
  name: "Sri Demo Devasthanam",
  nameLocal: "శ్రీ డెమో దేవస్థానం",
  orgType: "temple" as OrgType,
  localLanguage: "te",
  logoUrl: "/logo.svg",
  labels: { appTitle: { en: "Prasadam Projections", te: "ప్రసాదం అంచనాలు" } },
};

export interface ItemSeed {
  name: string;
  nameLocal: string;
  unit: string;
  category: string;
  /** demo values — confirm with the kitchen / stores before relying on them */
  shelfLifeDays: number;
  storage: string;
}

export const DEMO_ITEMS: ItemSeed[] = [
  { name: "Laddu", nameLocal: "లడ్డు", unit: "pcs", category: "Prasadam", shelfLifeDays: 15, storage: "PRAS" },
  { name: "Kalyana Laddu", nameLocal: "కళ్యాణ లడ్డు", unit: "pcs", category: "Prasadam", shelfLifeDays: 15, storage: "PRAS" },
  { name: "Vada", nameLocal: "వడ", unit: "pcs", category: "Prasadam", shelfLifeDays: 2, storage: "PRAS" },
  { name: "Appam", nameLocal: "అప్పం", unit: "pcs", category: "Prasadam", shelfLifeDays: 3, storage: "PRAS" },
  { name: "Pulihora", nameLocal: "పులిహోర", unit: "kg", category: "Prasadam", shelfLifeDays: 1, storage: "PRAS" },
  { name: "Chakkera Pongali", nameLocal: "చక్కెర పొంగలి", unit: "kg", category: "Prasadam", shelfLifeDays: 1, storage: "PRAS" },
  { name: "Daddojanam", nameLocal: "దద్దోజనం", unit: "kg", category: "Prasadam", shelfLifeDays: 1, storage: "PRAS" },
  { name: "Katte Pongali", nameLocal: "కట్టె పొంగలి", unit: "kg", category: "Prasadam", shelfLifeDays: 1, storage: "PRAS" },
  { name: "Kesari", nameLocal: "కేసరి", unit: "kg", category: "Prasadam", shelfLifeDays: 2, storage: "PRAS" },
  { name: "Panchamrutham", nameLocal: "పంచామృతం", unit: "ltr", category: "Prasadam", shelfLifeDays: 1, storage: "COLD" },
];

export const DEMO_RAW_MATERIALS: ItemSeed[] = [
  { name: "Bengal gram flour (Besan)", nameLocal: "శనగపిండి", unit: "kg", category: "Grains & pulses", shelfLifeDays: 180, storage: "DRY" },
  { name: "Raw rice", nameLocal: "బియ్యం", unit: "kg", category: "Grains & pulses", shelfLifeDays: 365, storage: "DRY" },
  { name: "Sugar", nameLocal: "చక్కెర", unit: "kg", category: "Sugar & jaggery", shelfLifeDays: 730, storage: "DRY" },
  { name: "Jaggery", nameLocal: "బెల్లం", unit: "kg", category: "Sugar & jaggery", shelfLifeDays: 180, storage: "DRY" },
  { name: "Ghee", nameLocal: "నెయ్యి", unit: "kg", category: "Oils & ghee", shelfLifeDays: 270, storage: "DRY" },
  { name: "Groundnut oil", nameLocal: "వేరుశనగ నూనె", unit: "ltr", category: "Oils & ghee", shelfLifeDays: 180, storage: "DRY" },
  { name: "Milk", nameLocal: "పాలు", unit: "ltr", category: "Dairy", shelfLifeDays: 2, storage: "COLD" },
  { name: "Curd", nameLocal: "పెరుగు", unit: "kg", category: "Dairy", shelfLifeDays: 3, storage: "COLD" },
  { name: "Cashew nuts", nameLocal: "జీడిపప్పు", unit: "kg", category: "Dry fruits & nuts", shelfLifeDays: 180, storage: "DRY" },
  { name: "Cardamom", nameLocal: "యాలకులు", unit: "kg", category: "Spices", shelfLifeDays: 365, storage: "DRY" },
  { name: "Tamarind", nameLocal: "చింతపండు", unit: "kg", category: "Spices", shelfLifeDays: 365, storage: "DRY" },
];

export const DEMO_PACKING: ItemSeed[] = [
  { name: "Laddu cover", nameLocal: "లడ్డు కవర్", unit: "pcs", category: "Covers & boxes", shelfLifeDays: 365, storage: "DRY" },
  { name: "Prasadam box (small)", nameLocal: "ప్రసాదం డబ్బా (చిన్న)", unit: "pcs", category: "Covers & boxes", shelfLifeDays: 365, storage: "DRY" },
  { name: "Leaf cup (donne)", nameLocal: "ఆకు దొన్నె", unit: "pcs", category: "Cups & plates", shelfLifeDays: 180, storage: "DRY" },
  { name: "Paper bag", nameLocal: "కాగితపు సంచి", unit: "pcs", category: "Covers & boxes", shelfLifeDays: 365, storage: "DRY" },
  { name: "Sticker label", nameLocal: "లేబుల్", unit: "pcs", category: "Labels", shelfLifeDays: 365, storage: "DRY" },
];

/** Demo recipes (illustrative quantities — the kitchen should confirm real ones). */
export const DEMO_BOMS: { product: string; outputQty: number; lines: { component: string; qty: number; wastagePct?: number }[] }[] = [
  {
    product: "Laddu",
    outputQty: 100,
    lines: [
      { component: "Bengal gram flour (Besan)", qty: 3.5 },
      { component: "Sugar", qty: 7 },
      { component: "Ghee", qty: 2.5, wastagePct: 2 },
      { component: "Cashew nuts", qty: 0.5 },
      { component: "Cardamom", qty: 0.05 },
      { component: "Laddu cover", qty: 100, wastagePct: 3 },
    ],
  },
  {
    product: "Pulihora",
    outputQty: 10,
    lines: [
      { component: "Raw rice", qty: 4 },
      { component: "Tamarind", qty: 0.4 },
      { component: "Groundnut oil", qty: 0.6, wastagePct: 2 },
      { component: "Leaf cup (donne)", qty: 80, wastagePct: 5 },
    ],
  },
];
