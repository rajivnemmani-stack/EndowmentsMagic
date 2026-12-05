import type { Audit } from "@/modules/platform/client";

// ---------------- procurement ----------------
export interface SupplierDTO extends Audit {
  id: number;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  gstin: string | null;
  notes: string | null;
  active: boolean;
}
