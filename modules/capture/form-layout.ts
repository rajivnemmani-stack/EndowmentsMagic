/**
 * Geometry of the printed projection form, in millimetres on an A4 portrait page.
 * The print page renders from these numbers and the photo reader samples from them,
 * so the two can never drift apart. Bump FORM_VERSION when anything here changes.
 */
const FORM_VERSION = 2; // v2: one quantity box per row (v1 had one box per digit)

export const PAGE_W = 210;
export const PAGE_H = 297;

/** Solid black alignment squares at the four corners. */
export const MARKER_SIZE = 10;
const M_INSET = 15; // marker centre distance from page edge
export const MARKERS = {
  tl: { x: M_INSET, y: M_INSET },
  tr: { x: PAGE_W - M_INSET, y: M_INSET },
  bl: { x: M_INSET, y: PAGE_H - M_INSET },
  br: { x: PAGE_W - M_INSET, y: PAGE_H - M_INSET },
} as const;

export const QR = { x: 160, y: 23, size: 28 };

export const HEADER = { x: 24, y: 22, w: 132 };
export const INSTRUCTIONS_Y = 51;
export const TABLE_HEAD = { y: 62, h: 7 };
const ROW_TOP = TABLE_HEAD.y + TABLE_HEAD.h; // 69
export const ROW_H = 11;
export const ROWS_PER_PAGE = 18; // 69 + 18*11 = 267
export const FOOTER_Y = 271;

export const COLS = {
  sno: { x: 24, w: 10 },
  item: { x: 34, w: 74 },
  unit: { x: 108, w: 20 },
  qty: { x: 128, w: 62 },
};

/** One quantity box per row (staff write the number naturally, e.g. "5000" or "120.5"). */
const QTY_BOX = { x: 131, w: 52, h: 8.6 };

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function rowY(rowIndex: number): number {
  return ROW_TOP + rowIndex * ROW_H;
}

export function qtyBox(rowIndex: number): Rect {
  return { x: QTY_BOX.x, y: rowY(rowIndex) + (ROW_H - QTY_BOX.h) / 2, w: QTY_BOX.w, h: QTY_BOX.h };
}

// ---------- QR payload ----------
// projection: "TP2|<sheetId>|<YYYY-MM>|<page>/<pages>|<itemId,...>"  (item ids in printed row order)
// daily sales: "TS2|<entityId>|<YYYY-MM-DD or ->|<page>/<pages>|<itemId,...>"  ("-" = undated form)

export interface FormPageInfo {
  kind: "projection" | "sales";
  /** projection: the sheet id · sales: the entity (organization) id */
  sheetId: number;
  /** projection: YYYY-MM · sales: YYYY-MM-DD, or "" when printed without a date */
  period: string;
  page: number;
  pages: number;
  itemIds: number[];
}

export function encodeFormQr(p: FormPageInfo): string {
  const tag = p.kind === "sales" ? "TS" : "TP";
  const period = p.kind === "sales" && !p.period ? "-" : p.period;
  return `${tag}${FORM_VERSION}|${p.sheetId}|${period}|${p.page}/${p.pages}|${p.itemIds.join(",")}`;
}

export function decodeFormQr(s: string): FormPageInfo | null {
  const m = /^T([PS])(\d+)\|(\d+)\|(\d{4}-\d{2}|\d{4}-\d{2}-\d{2}|-)\|(\d+)\/(\d+)\|([\d,]*)$/.exec(s.trim());
  if (!m || Number(m[2]) !== FORM_VERSION) return null;
  const kind = m[1] === "S" ? "sales" : "projection";
  // a projection form carries a month; a sales form a day (or "-")
  if (kind === "projection" ? !/^\d{4}-\d{2}$/.test(m[4]) : m[4].length === 7) return null;
  const itemIds = m[7] ? m[7].split(",").map(Number) : [];
  if (itemIds.length > ROWS_PER_PAGE || itemIds.some((n) => !Number.isInteger(n) || n <= 0)) return null;
  return { kind, sheetId: Number(m[3]), period: m[4] === "-" ? "" : m[4], page: Number(m[5]), pages: Number(m[6]), itemIds };
}

export function paginate<T>(rows: T[]): T[][] {
  const pages: T[][] = [];
  for (let i = 0; i < rows.length; i += ROWS_PER_PAGE) pages.push(rows.slice(i, i + ROWS_PER_PAGE));
  return pages.length ? pages : [[]];
}
