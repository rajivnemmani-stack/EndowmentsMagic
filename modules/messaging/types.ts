export interface OutboxDTO {
  id: number;
  channel: "whatsapp" | "email";
  to: string;
  toName: string | null;
  subject: string | null;
  body: string;
  template: string | null;
  ref: string | null;
  status: "queued" | "sent" | "delivered" | "read" | "failed" | "skipped";
  provider: string | null;
  error: string | null;
  attempts: number;
  createdBy: string;
  createdAt: string;
  sentAt: string | null;
}

export interface InboxDTO {
  id: number;
  channel: "whatsapp" | "email";
  from: string;
  fromName: string | null;
  body: string;
  receivedAt: string;
  outcome: string | null;
}

/** What is set up, for the Messages screen (no secrets). */
export interface ChannelStatusDTO {
  whatsapp: boolean;
  email: boolean;
}
