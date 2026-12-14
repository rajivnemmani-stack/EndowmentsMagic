import { describe, expect, it } from "vitest";
import { billLine, billMessage, reminderMessage } from "@/modules/billing/client";
import { parseWhatsAppWebhook } from "@/modules/messaging/client";
import { phoneE164, phoneKey } from "@/modules/platform/client";

describe("phone numbers", () => {
  it("match on the last 10 digits however they are written", () => {
    expect(phoneKey("+91 98480 12345")).toBe("9848012345");
    expect(phoneKey("098480-12345")).toBe("9848012345");
    expect(phoneKey("919848012345")).toBe("9848012345");
    expect(phoneKey("12345")).toBe("");
  });
  it("send in international form", () => {
    expect(phoneE164("98480 12345")).toBe("919848012345");
    expect(phoneE164("+91 98480 12345")).toBe("919848012345");
    expect(phoneE164("098480 12345")).toBe("919848012345");
  });
});

describe("bill text in the trader's style", () => {
  it("writes a line like he does", () => {
    expect(billLine("rosewater", 10, "doz", 84)).toBe("10 doz rosewater 84*10=840");
  });
  it("adds earlier balances like 3000 + 2520 = 5520 rs", () => {
    const m = billMessage({ lines: [{ name: "goupanchakam", qty: 10, unit: "doz", rate: 84 }, { name: "gangajal", qty: 10, unit: "doz", rate: 84 }, { name: "rosewater", qty: 10, unit: "doz", rate: 84 }], total: 2520 }, [3000]);
    expect(m).toContain("Total 2520 rs");
    expect(m).toContain("3000 + 2520 = 5520 rs");
    expect(m.trim().endsWith("Please make payment")).toBe(true);
  });
  it("reminds with every open bill and the total", () => {
    const m = reminderMessage("Ramesh", [{ billNo: "INV-1", billDate: "2026-11-08", balance: 3000 }, { billNo: "INV-2", billDate: "2026-12-05", balance: 1520 }]);
    expect(m).toContain("3000 + 1520 = 4520 rs");
  });
});

describe("WhatsApp webhook", () => {
  it("reads text messages, names and delivery receipts", () => {
    const body = {
      entry: [
        {
          changes: [
            {
              value: {
                metadata: { phone_number_id: "123" },
                contacts: [{ wa_id: "919848012345", profile: { name: "Ramesh" } }],
                messages: [{ from: "919848012345", id: "wamid.1", timestamp: "1700000000", type: "text", text: { body: "Ok anna tuesday" } }],
                statuses: [{ id: "wamid.0", status: "read" }, { id: "wamid.x", status: "failed", errors: [{ title: "Re-engagement message" }] }],
              },
            },
          ],
        },
      ],
    };
    const p = parseWhatsAppWebhook(body);
    expect(p.phoneNumberId).toBe("123");
    expect(p.messages).toEqual([{ id: "wamid.1", from: "919848012345", name: "Ramesh", text: "Ok anna tuesday", timestamp: 1700000000 }]);
    expect(p.statuses).toEqual([{ id: "wamid.0", status: "read", error: null }, { id: "wamid.x", status: "failed", error: "Re-engagement message" }]);
  });
  it("ignores junk", () => {
    expect(parseWhatsAppWebhook(null)).toEqual({ phoneNumberId: null, messages: [], statuses: [] });
  });
  it("a bill paid from their advance says so and asks for nothing", () => {
    const m = billMessage({ lines: [{ name: "rosewater", qty: 2, unit: "doz", rate: 84 }], total: 168, docNo: "INV-1", fromAdvance: 168, advanceLeft: 32 });
    expect(m).toContain("Paid from your advance 168 rs");
    expect(m).toContain("Advance left for your next bill 32 rs");
    expect(m).toContain("Nothing to pay. Thank you!");
    expect(m).not.toContain("Please make payment");
  });
  it("a bill partly paid from their advance asks for the rest", () => {
    const m = billMessage({ lines: [{ name: "rosewater", qty: 2, unit: "doz", rate: 84 }], total: 168, fromAdvance: 100 });
    expect(m).toContain("To pay 68 rs");
    expect(m).toContain("Please make payment");
  });
});

describe("billMessage with an advance and earlier balances", () => {
  it("leaves out a bill the advance paid in full from the sum", () => {
    const m = billMessage({ lines: [{ name: "Kumkum", qty: 2, unit: "pcs", rate: 250 }], total: 500, fromAdvance: 500 }, [1000]);
    expect(m).toContain("Paid from your advance 500 rs");
    expect(m).toContain("Earlier balance 1000 rs");
    expect(m).not.toContain("+ 0");
    expect(m).toContain("Please make payment");
  });
  it("adds this bill's part when some of it is still owed", () => {
    const m = billMessage({ lines: [{ name: "Kumkum", qty: 2, unit: "pcs", rate: 250 }], total: 500, fromAdvance: 200 }, [1000]);
    expect(m).toContain("1000 + 300 = 1300 rs");
  });
});

