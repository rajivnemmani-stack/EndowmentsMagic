/** capture: client-safe public API (UI, types, pure helpers). */
export { encodeFormQr, paginate } from "./form-layout";
export { loadPhoto, photoToDataUrl, photoToJpeg, readPrintedForm } from "./ocr/browser";
export type { LoadedPhoto } from "./ocr/browser";
export type { OcrRow } from "./types";
export { PaperFormPage, PRINT_CSS } from "./ui/PaperForm";
export { ocrReason } from "./ui/reasons";
