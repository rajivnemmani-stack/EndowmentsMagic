import type { TenantDTO } from "@/modules/platform/client";

/** A business as the platform console shows it. */
export interface BusinessDTO extends TenantDTO {
  entities: { id: number; name: string; orgType: string; people: number }[];
  /** its administrators (platform staff left out) */
  owners: { displayName: string; username: string; email: string | null; phone: string | null; lastLoginAt: string | null }[];
}
