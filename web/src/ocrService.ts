// src/services/ocrService.ts
import { createWorker } from "tesseract.js";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import ortWasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

// Stage 1A: Extract raw text from a photo, image, or canvas on-device
export async function extractTextFromImage(
  imageSource: File | Blob | string | HTMLCanvasElement,
): Promise<string> {
  const worker = await createWorker("eng");
  try {
    // Mode 3 is fully automatic page segmentation (no OSD traineddata required)
    await worker.setParameters({
      tessedit_pageseg_mode: "3" as unknown as never,
    });
    const {
      data: { text },
    } = await worker.recognize(imageSource);
    return text.trim();
  } catch (err) {
    console.warn("Tesseract recognize fallback attempt:", err);
    try {
      const {
        data: { text },
      } = await worker.recognize(imageSource);
      return text.trim();
    } catch {
      return "";
    }
  } finally {
    await worker.terminate();
  }
}

// ── Medical report extraction (private, on-device) ───────────────────────
// Tier 1: the PDF's own text layer (exact, instant, no OCR).
// Tier 2: PaddleOCR in the browser for scanned pages and photos. The model files (/ocr/)
//         and the ONNX runtime are served from this site, so nothing is sent anywhere.
// Tier 3: Tesseract.js, if PaddleOCR cannot load or finds nothing.

/** Same limit as the Android app: longer reports are truncated, not rejected. */
export const MAX_REPORT_PAGES = 10;
/** Longest edge for rendered PDF pages and report photos. */
const OCR_MAX_EDGE_PX = 2000;
/** A page with fewer letters than this in its text layer is treated as scanned. */
const MIN_TEXT_LAYER_LETTERS = 20;

type PaddleService = { recognize: (image: HTMLCanvasElement) => Promise<{ text: string }> };
let paddle: Promise<PaddleService> | null = null;

function loadPaddle(): Promise<PaddleService> {
  if (!paddle) {
    paddle = (async () => {
      const ort = await import("onnxruntime-web");
      // Served from this site; without this the library would fetch it from jsDelivr.
      ort.env.wasm.wasmPaths = { wasm: ortWasmUrl };
      ort.env.wasm.numThreads = 1;
      const { PaddleOcrService } = await import("ppu-paddle-ocr/web");
      const service = new PaddleOcrService({
        model: { detection: "/ocr/det.ort", recognition: "/ocr/rec.ort", charactersDictionary: "/ocr/dict.txt" },
        session: { executionProviders: ["wasm"] },
        processing: { engine: "canvas-native" },
        // Batched recognition was seen to drop the first line of a page; one line at a
        // time reads every line at about the same speed.
        // charactersDictionary stays empty: the dictionary comes from model.charactersDictionary.
        recognition: { recBatchSize: 1, charactersDictionary: [] },
      });
      await service.initialize();
      return service as unknown as PaddleService;
    })();
    // A failed load is retried next time instead of being cached forever.
    paddle.catch(() => {
      paddle = null;
    });
  }
  return paddle;
}

/** On-device OCR for a report page or label photo: PaddleOCR first, Tesseract when it fails or reads nothing. */
async function ocrCanvasOnDevice(canvas: HTMLCanvasElement): Promise<string> {
  try {
    const service = await loadPaddle();
    // PaddleOCR crops axis-aligned boxes, so even a 2° tilt garbles long lines.
    const text = (await service.recognize(deskew(canvas))).text.trim();
    if (/\p{L}{2,}/u.test(text)) return text;
  } catch (err) {
    console.warn("PaddleOCR unavailable, using Tesseract:", err);
  }
  return extractTextFromImage(canvas);
}

/**
 * Text angle in degrees (-10..10), found by projection profiles: rows of text line up into
 * sharp peaks only when the projection angle matches the text angle.
 */
export function estimateSkewDegrees(canvas: HTMLCanvasElement): number {
  const scale = Math.min(1, 600 / Math.max(canvas.width, canvas.height));
  const w = Math.max(1, Math.round(canvas.width * scale));
  const h = Math.max(1, Math.round(canvas.height * scale));
  const small = document.createElement("canvas");
  small.width = w;
  small.height = h;
  const ctx = small.getContext("2d", { willReadFrequently: true });
  if (!ctx) return 0;
  ctx.drawImage(canvas, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;

  // Otsu threshold separates ink from background.
  const gray = new Uint8Array(w * h);
  const hist = new Float64Array(256);
  for (let i = 0; i < gray.length; i++) {
    const g = (data[i * 4] * 299 + data[i * 4 + 1] * 587 + data[i * 4 + 2] * 114) / 1000;
    gray[i] = g;
    hist[gray[i]]++;
  }
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0;
  let weightB = 0;
  let best = 0;
  let threshold = 128;
  for (let t = 0; t < 256; t++) {
    weightB += hist[t];
    if (!weightB || weightB === gray.length) continue;
    sumB += t * hist[t];
    const mB = sumB / weightB;
    const mF = (sum - sumB) / (gray.length - weightB);
    const between = weightB * (gray.length - weightB) * (mB - mF) ** 2;
    if (between > best) {
      best = between;
      threshold = t;
    }
  }
  const dark: number[] = [];
  const light: number[] = [];
  for (let i = 0; i < gray.length; i++) (gray[i] <= threshold ? dark : light).push(i);
  // Ink is the smaller group (handles light text on a dark pack too).
  const ink = dark.length <= light.length ? dark : light;
  if (ink.length < 200) return 0;
  const step = Math.max(1, Math.floor(ink.length / 40000));

  const score = (deg: number) => {
    const rad = (deg * Math.PI) / 180;
    const sin = Math.sin(rad);
    const cos = Math.cos(rad);
    const offset = w + h;
    const rows = new Float64Array(2 * offset + 1);
    for (let k = 0; k < ink.length; k += step) {
      const x = ink[k] % w;
      const y = (ink[k] - x) / w;
      rows[Math.round(y * cos - x * sin) + offset]++;
    }
    let s = 0;
    for (const r of rows) s += r * r;
    return s;
  };
  let bestDeg = 0;
  let bestScore = score(0);
  for (let deg = -10; deg <= 10; deg += 0.5) {
    const s = score(deg);
    if (s > bestScore) {
      bestScore = s;
      bestDeg = deg;
    }
  }
  const coarse = bestDeg;
  for (let deg = coarse - 0.4; deg <= coarse + 0.4; deg += 0.1) {
    const s = score(deg);
    if (s > bestScore) {
      bestScore = s;
      bestDeg = deg;
    }
  }
  return Math.round(bestDeg * 10) / 10;
}

/** Returns the canvas rotated level, or the same canvas when it is already straight. */
function deskew(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const deg = estimateSkewDegrees(canvas);
  if (Math.abs(deg) < 0.3) return canvas;
  const rad = (-deg * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const [out, ctx] = whiteCanvas(canvas.width * cos + canvas.height * sin, canvas.width * sin + canvas.height * cos);
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate(rad);
  ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  return out;
}

function whiteCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable.");
  // PDF pages have no background; OCR on a transparent page sees nothing.
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return [canvas, ctx];
}

/** Text layer of one page, with line breaks kept so table rows stay on their own lines. */
async function pageTextLayer(page: pdfjsLib.PDFPageProxy): Promise<string> {
  const content = await page.getTextContent();
  let text = "";
  for (const item of content.items) {
    if (!("str" in item)) continue;
    text += item.str;
    text += item.hasEOL ? "\n" : item.str && !item.str.endsWith(" ") ? " " : "";
  }
  return text.replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").trim();
}

export interface ReportExtraction {
  text: string;
  pagesRead: number;
  totalPages: number;
  skippedPages: number[];
  ocrPages: number;
}

/** Extracts every page of a PDF: text layer when present, on-device OCR otherwise. */
export async function extractReportPdf(file: File): Promise<ReportExtraction> {
  const task = pdfjsLib.getDocument({ data: await file.arrayBuffer() });
  const pdf = await task.promise;
  const limit = Math.min(pdf.numPages, MAX_REPORT_PAGES);
  const pages: string[] = [];
  const skippedPages: number[] = [];
  let ocrPages = 0;

  for (let n = 1; n <= limit; n++) {
    try {
      const page = await pdf.getPage(n);
      let text = await pageTextLayer(page);
      if ((text.match(/\p{L}/gu) || []).length < MIN_TEXT_LAYER_LETTERS) {
        const base = page.getViewport({ scale: 1 });
        const scale = Math.min(3, OCR_MAX_EDGE_PX / Math.max(base.width, base.height));
        const viewport = page.getViewport({ scale });
        const [canvas, ctx] = whiteCanvas(viewport.width, viewport.height);
        await page.render({ canvasContext: ctx, viewport, canvas } as unknown as never).promise;
        text = await ocrCanvasOnDevice(canvas);
        ocrPages++;
      }
      page.cleanup();
      if (text.trim()) pages.push(limit > 1 ? `Page ${n}\n${text.trim()}` : text.trim());
      else skippedPages.push(n);
    } catch (err) {
      console.warn(`Report page ${n} could not be read:`, err);
      skippedPages.push(n);
    }
  }
  await task.destroy();
  return { text: pages.join("\n\n"), pagesRead: pages.length, totalPages: pdf.numPages, skippedPages, ocrPages };
}

/** A photo (file or data URL), turned upright using its camera rotation and scaled for OCR. */
async function photoToCanvas(source: Blob | string): Promise<HTMLCanvasElement> {
  const blob = typeof source === "string" ? await (await fetch(source)).blob() : source;
  const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
  const scale = Math.min(1, OCR_MAX_EDGE_PX / Math.max(bitmap.width, bitmap.height));
  const [canvas, ctx] = whiteCanvas(bitmap.width * scale, bitmap.height * scale);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

/**
 * Label photo text, read on this device. Used when Gemini Flash cannot read the label
 * (offline, slow, over quota): PaddleOCR first, Tesseract as the last resort.
 */
export async function extractLabelTextOnDevice(source: Blob | string): Promise<string> {
  return ocrCanvasOnDevice(await photoToCanvas(source));
}

/** Report photo: corrected for camera rotation, scaled, then read on-device. */
export async function extractReportImage(file: Blob): Promise<ReportExtraction> {
  const text = await ocrCanvasOnDevice(await photoToCanvas(file));
  return { text, pagesRead: text ? 1 : 0, totalPages: 1, skippedPages: text ? [] : [1], ocrPages: 1 };
}

export function isPdfFile(file: File): boolean {
  return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
}

/** Unified on-device text extractor for medical reports (PDF or image). */
export async function extractTextFromReportFile(file: File): Promise<string> {
  return (isPdfFile(file) ? await extractReportPdf(file) : await extractReportImage(file)).text;
}
