import { describe, expect, it } from "vitest";
import {
  MARKERS, MARKER_SIZE, PAGE_H, PAGE_W, QR, ROWS_PER_PAGE, FOOTER_Y,
  decodeFormQr, encodeFormQr, paginate, qtyBox, rowY,
} from "@/modules/capture/form-layout";

describe("QR payload", () => {
  it("round-trips", () => {
    const p = { kind: "projection" as const, sheetId: 42, period: "2027-01", page: 1, pages: 2, itemIds: [3, 1, 7] };
    expect(decodeFormQr(encodeFormQr(p))).toEqual(p);
  });
  it("round-trips daily-sales forms, dated and undated", () => {
    const d = { kind: "sales" as const, sheetId: 5, period: "2026-11-30", page: 1, pages: 1, itemIds: [9, 4] };
    expect(decodeFormQr(encodeFormQr(d))).toEqual(d);
    const u = { ...d, period: "" };
    expect(encodeFormQr(u)).toContain("|-|");
    expect(decodeFormQr(encodeFormQr(u))).toEqual(u);
    expect(decodeFormQr("TS2|5|2026-11|1/1|9")).toBeNull(); // a month is not a sale date
    expect(decodeFormQr("TP2|5|2026-11-30|1/1|9")).toBeNull(); // a day is not a projection month
  });
  it("rejects foreign or tampered codes", () => {
    expect(decodeFormQr("https://example.com")).toBeNull();
    expect(decodeFormQr("TP9|1|2027-01|1/1|1,2")).toBeNull();
    expect(decodeFormQr("TP1|1|2027-01|1/1|1,2")).toBeNull(); // old per-digit-box form
    expect(decodeFormQr("TP1|1|2027-01|1/1|1,x")).toBeNull();
  });
});

describe("geometry", () => {
  const inside = (x: number, y: number) => x > 0 && y > 0 && x < PAGE_W && y < PAGE_H;
  it("keeps every quantity box on the page, clear of the markers, above the footer", () => {
    for (let r = 0; r < ROWS_PER_PAGE; r++)
      for (const b of [qtyBox(r)]) {
        expect(inside(b.x, b.y) && inside(b.x + b.w, b.y + b.h)).toBe(true);
        expect(b.y + b.h).toBeLessThan(FOOTER_Y);
        for (const m of Object.values(MARKERS)) {
          const overlapX = b.x < m.x + MARKER_SIZE / 2 && b.x + b.w > m.x - MARKER_SIZE / 2;
          const overlapY = b.y < m.y + MARKER_SIZE / 2 && b.y + b.h > m.y - MARKER_SIZE / 2;
          expect(overlapX && overlapY).toBe(false);
        }
      }
  });
  it("boxes of neighbouring rows do not touch (room for the ±4 mm snap search to stay unambiguous)", () => {
    expect(qtyBox(1).y - (qtyBox(0).y + qtyBox(0).h)).toBeGreaterThan(2);
  });
  it("QR sits clear of the table", () => expect(QR.y + QR.size).toBeLessThan(rowY(0)));
  it("paginates", () => {
    expect(paginate([]).length).toBe(1);
    expect(paginate(Array.from({ length: ROWS_PER_PAGE + 1 }, (_, i) => i)).map((p) => p.length)).toEqual([ROWS_PER_PAGE, 1]);
  });
});
