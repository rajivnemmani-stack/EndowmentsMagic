import type { InboxDTO, OutboxDTO } from "@/modules/messaging/client";
import type { ReminderSettings } from "@/modules/platform/client";

/** Everything the Messages screen shows, in one answer. */
export interface MessagesBundle {
  outbox: OutboxDTO[];
  inbox: InboxDTO[];
  /** which channels really send (false = recorded only) */
  channels: { whatsapp: boolean; email: boolean };
  /** customers with a mobile number (names for conversations, numbers to try the assistant with) */
  contacts: { name: string; phone: string; reseller: boolean }[];
  /** the viewer's own mobile number (owner commands) */
  myPhone: string | null;
  /** null when the business has no customer bills (reminders are about bills) */
  reminders: { settings: ReminderSettings; planned: { name: string; phone: string; bills: number; total: number }[] } | null;
  /** platform operators only: sign-in emails (reset links, invitations) */
  platformMail: OutboxDTO[] | null;
}
