/** One row read off a photo (form reader or AI). */
export interface OcrRow {
  itemId: number;
  qty: number;
  confidence: number;
  needsReview: boolean;
  /** why it needs review, for the tooltip */
  reason?: string;
}
