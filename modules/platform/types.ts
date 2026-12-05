/** DTOs shared between API routes and the browser. */
export type OrgType = "temple" | "retail" | "restaurant" | "manufacturing" | "other";

export type OrgLabels = Partial<Record<"appTitle" | "item" | "items", Partial<Record<string, string>>>>;

/** who last changed a master record, and when */
export interface Audit {
  updatedBy: string;
  updatedAt: string;
}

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
