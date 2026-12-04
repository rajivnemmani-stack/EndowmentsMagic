/**
 * Geometry of the printed projection form, in millimetres on an A4 portrait page.
 * The print page renders from these numbers and the photo reader samples from them,
 * so the two can never drift apart. Bump FORM_VERSION when anything here changes.
 */
export const FORM_VERSION = 2; // v2: one quantity box per row (v1 had one box per digit)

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
export const ROW_TOP = TABLE_HEAD.y + TABLE_HEAD.h; // 69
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
export const QTY_BOX = { x: 131, w: 52, h: 8.6 };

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
// "TP2|<sheetId>|<period>|<page>/<pages>|<itemId,itemId,...>"  (item ids in printed row order)

export interface FormPageInfo {
  sheetId: number;
  period: string;
  page: number;
  pages: number;
  itemIds: number[];
}

export function encodeFormQr(p: FormPageInfo): string {
  return `TP${FORM_VERSION}|${p.sheetId}|${p.period}|${p.page}/${p.pages}|${p.itemIds.join(",")}`;
}

export function decodeFormQr(s: string): FormPageInfo | null {
  const m = /^TP(\d+)\|(\d+)\|(\d{4}-\d{2})\|(\d+)\/(\d+)\|([\d,]*)$/.exec(s.trim());
  if (!m || Number(m[1]) !== FORM_VERSION) return null;
  const itemIds = m[6] ? m[6].split(",").map(Number) : [];
  if (itemIds.length > ROWS_PER_PAGE || itemIds.some((n) => !Number.isInteger(n) || n <= 0)) return null;
  return { sheetId: Number(m[2]), period: m[3], page: Number(m[4]), pages: Number(m[5]), itemIds };
}

export function paginate<T>(rows: T[]): T[][] {
  const pages: T[][] = [];
  for (let i = 0; i < rows.length; i += ROWS_PER_PAGE) pages.push(rows.slice(i, i + ROWS_PER_PAGE));
  return pages.length ? pages : [[]];
}
