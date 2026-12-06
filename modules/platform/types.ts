/** DTOs shared between API routes and the browser. */
export type OrgType = "temple" | "retail" | "restaurant" | "manufacturing" | "other";

export type OrgLabels = Partial<Record<"appTitle" | "item" | "items", Partial<Record<string, string>>>>;

/** who last changed a master record, and when */
export interface Audit {
  updatedBy: string;
  updatedAt: string;
}

/** Automatic payment reminders (WhatsApp) for money customers owe. */
export interface ReminderSettings {
  enabled: boolean;
  /** remind again every N days while a bill stays unpaid */
  everyDays: number;
  /** only between these hours, India time (24h clock) */
  fromHour: number;
  toHour: number;
  /** stop after this many reminders for one customer (null = no limit) */
  maxCount: number | null;
}

export interface OrgSettings {
  reminders?: Partial<ReminderSettings>;
}

export const DEFAULT_REMINDERS: ReminderSettings = { enabled: false, everyDays: 3, fromHour: 9, toHour: 20, maxCount: null };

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
  settings: OrgSettings;
  tenantId: number;
}

export interface EntityDTO {
  id: number;
  name: string;
  nameLocal: string | null;
  orgType: string;
  /** the viewer's role there */
  role: string;
  canManageUsers: boolean;
  userCount: number;
  createdBy: string;
  createdAt: string;
}

/** A business (tenant) on the platform. */
export interface TenantDTO {
  id: number;
  name: string;
  plan: string;
  /** module keys switched on */
  modules: string[];
  status: "active" | "suspended";
  createdAt: string;
  createdBy: string;
}
