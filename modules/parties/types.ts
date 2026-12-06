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

// ---------------- receivables ----------------
export interface ClientDTO extends Audit {
  id: number;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  gstin: string | null;
  pan: string | null;
  creditDays: number;
  /** price group; null = standard prices */
  groupId: number | null;
  isReseller: boolean;
  whatsappOptIn: boolean;
  remindersOff: boolean;
  notes: string | null;
  active: boolean;
}

/** An area or kind of buyer with its own prices. */
export interface ClientGroupDTO extends Audit {
  id: number;
  name: string;
  nameLocal: string | null;
  notes: string | null;
  active: boolean;
}
