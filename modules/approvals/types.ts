type Value = string | number | boolean | null;
/** A record as shown in a request: field label → value in words (field order = display order). */
export type Snapshot = Record<string, Value>;
/** As stored and sent: ordered [label, value] pairs (JSON objects in Postgres don't keep key order). */
export type SnapshotRows = [string, Value][];

export type ApprovalStatus = "pending" | "applying" | "approved" | "rejected" | "withdrawn" | "failed";
export type ApprovalOperation = "create" | "update" | "delete" | "reopen" | "reverse" | "unlock" | "other";
type ApprovalStep = "submitted" | "approved" | "rejected" | "withdrawn" | "failed";

interface ApprovalEventDTO {
  step: ApprovalStep;
  byName: string;
  byRole: string;
  note: string | null;
  at: string;
}

export interface ApprovalDTO {
  id: number;
  entityId: number;
  entityName: string;
  action: string;
  operation: ApprovalOperation;
  ref: string | null;
  title: string;
  reason: string | null;
  before: SnapshotRows | null;
  after: SnapshotRows | null;
  status: ApprovalStatus;
  requestedBy: number;
  requestedByName: string;
  requestedAt: string;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  error: string | null;
  /** the approval flow so far */
  events: ApprovalEventDTO[];
  /** earlier requests for the same record (newest first) */
  earlier: { id: number; title: string; status: ApprovalStatus; requestedByName: string; requestedAt: string; decidedByName: string | null; decidedAt: string | null; decisionNote: string | null }[];
}

/** For the bell: what needs this person's attention. */
export interface ApprovalSummaryDTO {
  /** requests waiting for my decision (all my entities) */
  toDecide: number;
  /** decisions on my requests I haven't seen */
  decided: number;
  /** my requests still waiting */
  waiting: number;
  /** for a decider, the newest waiting for them; for anyone else, their own unseen (answers first) */
  latest: SummaryItem[];
  /** always their own unseen requests, answers first (a shop's staff bell, even for someone who decides elsewhere) */
  mine: SummaryItem[];
}

export interface SummaryItem {
  id: number;
  title: string;
  entityName: string;
  requestedByName: string;
  requestedAt: string;
  status: ApprovalStatus;
}

/** What a gated API call answers when the change was sent for approval instead of done. */
export interface PendingApproval {
  pending: true;
  requestId: number;
  message: string;
}
