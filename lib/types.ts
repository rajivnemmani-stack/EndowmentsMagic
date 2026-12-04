/** DTOs shared between API routes and the browser. */
export type OrgType = "temple" | "retail" | "restaurant" | "manufacturing" | "other";
export type LineSource = "manual" | "form_ocr" | "ai_ocr";
export type SheetStatus = "draft" | "submitted";
export type ItemType = "finished_good" | "raw_material" | "packing_material";
export type OrgLabels = Partial<Record<"appTitle" | "item" | "items", Partial<Record<string, string>>>>;

export interface OrgDTO {
  id: number;
  name: string;
  nameLocal: string | null;
  orgType: OrgType;
  /** second language for names/UI ("te"…); null = English only */
  localLanguage: string | null;
  logoUrl: string | null;
  bannerUrl: string | null;
  brandColor: string | null;
  labels: OrgLabels;
}

export interface UnitDTO {
  id: number;
  code: string;
  name: string;
  nameLocal: string | null;
  allowDecimal: boolean;
  active: boolean;
}

export interface StorageDTO {
  id: number;
  code: string;
  name: string;
  nameLocal: string | null;
  condition: string | null;
  active: boolean;
}

export interface CategoryDTO {
  id: number;
  itemType: ItemType;
  name: string;
  nameLocal: string | null;
  sortOrder: number;
}

export interface ItemDTO {
  id: number;
  itemType: ItemType;
  code: string | null;
  name: string;
  nameLocal: string | null;
  categoryId: number | null;
  unitId: number;
  /** unit code, e.g. "pcs" (denormalised for grids/forms) */
  unit: string;
  /** from the unit: whole numbers only when false */
  allowDecimal: boolean;
  active: boolean;
  sortOrder: number;
  /** days fit for use/sale; null = not tracked */
  shelfLifeDays: number | null;
  storageId: number | null;
}

export interface LineDTO {
  itemId: number;
  qty: number;
  source: LineSource;
  confidence: number | null;
  needsReview: boolean;
  /** client-only: value before a photo read changed it (shown as "was …" until confirmed) */
  prevQty?: number;
}

export interface SheetDTO {
  id: number;
  period: string;
  status: SheetStatus;
  hasImage: boolean;
  updatedAt: string;
  submittedAt: string | null;
}

export interface SheetBundle {
  org: OrgDTO;
  units: UnitDTO[];
  /** active items + any inactive item still used on this sheet */
  items: ItemDTO[];
  sheet: SheetDTO;
  /** in display order, top first */
  lines: LineDTO[];
}

/** One row read off a photo (form reader or AI). */
export interface OcrRow {
  itemId: number;
  qty: number;
  confidence: number;
  needsReview: boolean;
  /** why it needs review, for the tooltip */
  reason?: string;
}

/** The signed-in user as the browser sees it. */
export interface MeDTO {
  id: number;
  username: string;
  displayName: string;
  role: { id: number; code: string; name: string };
  permissions: string[];
  mustChangePassword: boolean;
  /** false = POC mode: no login needed (see AUTH_REQUIRED) */
  authRequired: boolean;
  /** POC mode only: other accounts you can switch to for testing */
  switchable?: { username: string; displayName: string; role: string }[];
}

export interface RoleDTO {
  id: number;
  code: string;
  name: string;
  description: string | null;
  permissions: string[];
  isSystem: boolean;
  userCount: number;
}

export interface UserDTO {
  id: number;
  username: string;
  displayName: string;
  phone: string | null;
  roleId: number;
  active: boolean;
  mustChangePassword: boolean;
  locked: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export type BomStatus = "draft" | "active" | "archived";

export interface BomLineDTO {
  /** raw or packing material; qty is in its unit */
  componentId: number;
  /** per batch */
  qty: number;
  /** extra % expected to be lost */
  wastagePct: number;
  notes: string | null;
}

export interface BomDTO {
  id: number;
  itemId: number;
  version: number;
  status: BomStatus;
  /** batch size, in the product's unit */
  outputQty: number;
  notes: string | null;
  createdBy: string;
  activatedBy: string | null;
  activatedAt: string | null;
  updatedAt: string;
  lines: BomLineDTO[];
}

/** One row per finished good on the BOM screen's list. */
export interface BomSummaryDTO {
  itemId: number;
  activeVersion: number | null;
  hasDraft: boolean;
  componentCount: number;
}

export type MoveType = "receipt" | "production" | "consumption" | "issue" | "adjustment" | "expiry_writeoff";

/** One line per item on the stock screen (all quantities in the item's unit). */
export interface StockRowDTO {
  itemId: number;
  /** usable stock (not expired) */
  onHand: number;
  /** part of onHand that expires within the item's "soon" window */
  expiringSoon: number;
  expired: number;
  lotCount: number;
  nextExpiry: string | null;
}

export interface LotDTO {
  lotId: number;
  itemId: number;
  lotNo: string;
  storageId: number | null;
  receivedOn: string;
  expiryDate: string | null;
  balance: number;
}

export interface MoveDTO {
  id: number;
  date: string;
  type: MoveType;
  itemId: number;
  lotNo: string;
  qty: number;
  docNo: string;
  note: string | null;
  createdBy: string;
}

export interface ProductionPlanDTO {
  itemId: number;
  qty: number;
  bom: { id: number; version: number; outputQty: number } | null;
  lines: { componentId: number; required: number; available: number; shortage: number }[];
  ok: boolean;
}
