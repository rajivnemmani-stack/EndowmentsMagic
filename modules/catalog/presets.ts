import type { OrgType } from "@/modules/platform/client";
interface UnitSeed {
  code: string;
  name: string;
  nameLocal?: string;
  allowDecimal: boolean;
}

const COMMON_UNITS: UnitSeed[] = [
  { code: "pcs", name: "Pieces", nameLocal: "పీసులు", allowDecimal: false },
  { code: "kg", name: "Kilograms", allowDecimal: true },
  { code: "ltr", name: "Litres", allowDecimal: true },
];

interface StorageSeed {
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

interface Preset {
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
    units: [...COMMON_UNITS, { code: "box", name: "Boxes", nameLocal: "పెట్టె", allowDecimal: false }, { code: "doz", name: "Dozens", nameLocal: "డజను", allowDecimal: true }],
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
