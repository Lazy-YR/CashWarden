import { Ocr } from '@capgo/capacitor-ocr'
import Tesseract from 'tesseract.js'
import workerUrl from 'tesseract.js/dist/worker.min.js?url'
import coreUrl from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url'
import { isNativePlatform } from './capacitorBridge'

export interface OcrProgress {
  label: string
  progress: number
}

export interface OcrOptions {
  /** Native file path on Android/iOS to avoid re-encoding the image through canvas. */
  nativePath?: string
  /** Optional app language code (e.g. 'hi', 'mr', 'en') used to choose Devanagari vs Latin script automatically. */
  language?: string
  /** Force a specific ML Kit script if desired. */
  script?: 'latin' | 'devanagari'
}

type Logger = (p: OcrProgress) => void

let workerPromise: Promise<Tesseract.Worker> | null = null
let activeLogger: Logger | undefined

function mapStatus(status: string): string {
  if (/loading tesseract core/i.test(status)) return 'ocr_core'
  if (/initializing/i.test(status)) return 'ocr_init'
  if (/loading language|traineddata/i.test(status)) return 'ocr_lang'
  if (/recognizing/i.test(status)) return 'ocr_reading'
  return 'ocr_prepare'
}

async function getWorker(): Promise<Tesseract.Worker> {
  if (!workerPromise) {
    workerPromise = Tesseract.createWorker('eng', 1, {
      workerPath: workerUrl,
      corePath: coreUrl,
      workerBlobURL: true,
      logger: (m) => {
        activeLogger?.({ label: mapStatus(m.status), progress: typeof m.progress === 'number' ? m.progress : 0 })
      },
    }).catch((err) => {
      workerPromise = null
      throw err
    })
  }
  return workerPromise
}

async function decodeImage(blob: Blob): Promise<ImageBitmap | HTMLImageElement> {
  return createImageBitmap(blob, { imageOrientation: 'from-image' }).catch(async () => {
    const url = URL.createObjectURL(blob)
    try {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve()
        img.onerror = () => reject(new Error('Could not read image'))
        img.src = url
      })
      return img
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 2000)
    }
  })
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
    reader.onerror = () => reject(new Error('Could not read image bytes'))
    reader.readAsDataURL(blob)
  })
}

/**
 * Prepares an image for native Google ML Kit without double-JPEG compression:
 * - If the file is already a standard JPEG/PNG under 4 MB, sends its original bytes directly.
 * - Otherwise resizes once to <= 2400px and encodes lossless PNG so sharp text edges stay intact.
 */
async function blobToNativeDataUrl(blob: Blob): Promise<string> {
  const mime = (blob.type || '').toLowerCase()
  if ((mime === 'image/jpeg' || mime === 'image/png') && blob.size > 0 && blob.size <= 4 * 1024 * 1024) {
    const direct = await readBlobAsDataUrl(blob)
    if (direct.startsWith('data:image/')) return direct
  }

  const bitmap = await decodeImage(blob)
  const w0 = 'width' in bitmap ? bitmap.width : 1000
  const h0 = 'height' in bitmap ? bitmap.height : 1000
  const maxSide = 2400
  const scale = Math.min(1, maxSide / Math.max(w0, h0))
  const width = Math.max(1, Math.round(w0 * scale))
  const height = Math.max(1, Math.round(h0 * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is not available on this device')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(bitmap as CanvasImageSource, 0, 0, width, height)
  return canvas.toDataURL('image/png')
}

interface OcrLineLike {
  text?: string
  confidence?: number
  boundingBox?: { left?: number; top?: number; width?: number; height?: number }
}

interface OcrBlockLike {
  text?: string
  lines?: OcrLineLike[]
}

/**
 * Rebuilds visual table rows from ML Kit bounding boxes using vertical overlap
 * so tightly stacked invoice rows stay cleanly separated.
 */
function reconstructLayoutText(blocks: OcrBlockLike[] | undefined, fallbackText: string): { text: string; confidence: number } {
  if (!blocks || !blocks.length) {
    return { text: fallbackText.trim(), confidence: fallbackText.trim() ? 88 : 0 }
  }

  const lines: Array<{ text: string; top: number; bottom: number; centerY: number; left: number; height: number; confidence?: number }> = []
  for (const block of blocks) {
    for (const line of block.lines ?? []) {
      const text = (line.text ?? '').trim()
      if (!text) continue
      const box = line.boundingBox
      const top = box?.top ?? 0
      const height = Math.max(8, box?.height ?? 20)
      lines.push({
        text,
        top,
        bottom: top + height,
        centerY: top + height / 2,
        left: box?.left ?? 0,
        height,
        confidence: line.confidence,
      })
    }
  }

  if (!lines.length) {
    return { text: fallbackText.trim(), confidence: fallbackText.trim() ? 88 : 0 }
  }

  const hasBoxes = lines.some((l) => l.top > 0 || l.left > 0)
  if (!hasBoxes) {
    return { text: fallbackText.trim() || lines.map((l) => l.text).join('\n'), confidence: 88 }
  }

  lines.sort((a, b) => a.centerY - b.centerY || a.left - b.left)

  const rows: Array<{ top: number; bottom: number; centerY: number; items: typeof lines }> = []
  for (const line of lines) {
    let matchedRow: (typeof rows)[number] | null = null
    let bestScore = 0

    for (let i = Math.max(0, rows.length - 3); i < rows.length; i++) {
      const row = rows[i]
      const overlap = Math.min(row.bottom, line.bottom) - Math.max(row.top, line.top)
      const minH = Math.min(row.bottom - row.top, line.height)
      const overlapRatio = minH > 0 ? overlap / minH : 0
      const centerDiff = Math.abs(row.centerY - line.centerY)
      if (overlapRatio >= 0.45 && centerDiff <= Math.max(10, minH * 0.55)) {
        if (overlapRatio > bestScore) {
          bestScore = overlapRatio
          matchedRow = row
        }
      }
    }

    if (matchedRow) {
      matchedRow.items.push(line)
      const count = matchedRow.items.length
      matchedRow.centerY = (matchedRow.centerY * (count - 1) + line.centerY) / count
      matchedRow.top = Math.min(matchedRow.top, line.top)
      matchedRow.bottom = Math.max(matchedRow.bottom, line.bottom)
    } else {
      rows.push({ top: line.top, bottom: line.bottom, centerY: line.centerY, items: [line] })
    }
  }

  rows.sort((a, b) => a.centerY - b.centerY)

  const formatted = rows
    .map((row) => {
      row.items.sort((a, b) => a.left - b.left)
      return row.items.map((item) => item.text).join(' | ')
    })
    .join('\n')

  const confs = lines.map((l) => l.confidence).filter((c): c is number => typeof c === 'number' && c > 0)
  const avgConf = confs.length
    ? Math.round((confs.reduce((a, b) => a + b, 0) / confs.length) * (confs[0] <= 1 ? 100 : 1))
    : 90

  return { text: formatted.trim() || fallbackText.trim(), confidence: avgConf }
}

const DEVANAGARI_LANGS = new Set(['hi', 'mr', 'sa', 'mai'])

async function invokeNativeRecognize(
  source: { path?: string; base64?: string },
  script: 'latin' | 'devanagari',
): Promise<{ text: string; confidence: number } | null> {
  try {
    const result = await Ocr.recognizeText({
      ...source,
      recognitionLevel: 'accurate',
      script,
    })
    const blocks = result.blocks as unknown as OcrBlockLike[] | undefined
    const reconstructed = reconstructLayoutText(blocks, result.text ?? '')
    if (reconstructed.text) return reconstructed
    return { text: (result.text ?? '').trim(), confidence: result.text?.trim() ? 85 : 0 }
  } catch (err) {
    console.warn(`[CashWarden] ML Kit (${script}) failed:`, err)
    return null
  }
}

async function runNativeOcr(
  source: { path?: string; base64?: string },
  onProgress?: Logger,
  options?: OcrOptions,
): Promise<{ text: string; confidence: number } | null> {
  if (!isNativePlatform()) return null
  try {
    const { supported } = await Ocr.isSupported()
    if (!supported) return null
    onProgress?.({ label: 'ocr_reading', progress: 0.4 })

    const preferDevanagari =
      options?.script === 'devanagari' ||
      (!options?.script && Boolean(options?.language && DEVANAGARI_LANGS.has(options.language)))

    const primaryScript: 'latin' | 'devanagari' = preferDevanagari ? 'devanagari' : 'latin'
    const secondaryScript: 'latin' | 'devanagari' = primaryScript === 'devanagari' ? 'latin' : 'devanagari'

    const first = await invokeNativeRecognize(source, primaryScript)

    // If Devanagari wasn't bundled or Latin found almost no text (e.g. a Hindi bill scanned in English UI), try the alternate script
    const firstLen = first?.text.replace(/\s/g, '').length ?? 0
    if (!first || firstLen < 18) {
      onProgress?.({ label: 'ocr_reading', progress: 0.72 })
      const second = await invokeNativeRecognize(source, secondaryScript)
      const secondLen = second?.text.replace(/\s/g, '').length ?? 0
      onProgress?.({ label: 'ocr_reading', progress: 1 })
      if (second && secondLen > firstLen) return second
    }

    onProgress?.({ label: 'ocr_reading', progress: 1 })
    return first
  } catch (err) {
    console.warn('[CashWarden] Native ML Kit OCR unavailable, falling back to Tesseract', err)
    return null
  }
}

/**
 * Local illumination normalization (integral-image background division) + contrast stretch.
 * Removes uneven desk shadows and warm room lighting so faint pencil and thermal receipts read cleanly.
 */
export function enhanceCanvasIllumination(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return
  const w = canvas.width
  const h = canvas.height
  if (w < 8 || h < 8) return
  try {
    const imgData = ctx.getImageData(0, 0, w, h)
    const px = imgData.data
    const n = w * h
    const gray = new Uint8Array(n)
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      gray[i] = Math.round(0.299 * px[p] + 0.587 * px[p + 1] + 0.114 * px[p + 2])
    }

    // Build 2D integral image for O(1) local background estimation
    const stride = w + 1
    const integral = new Float64Array(stride * (h + 1))
    for (let y = 0; y < h; y++) {
      let rowSum = 0
      const srcRow = y * w
      const curRow = (y + 1) * stride
      const prevRow = y * stride
      for (let x = 0; x < w; x++) {
        rowSum += gray[srcRow + x]
        integral[curRow + x + 1] = integral[prevRow + x + 1] + rowSum
      }
    }

    // Radius ~3% of larger dimension (clamped 16..56px) captures local paper lighting without erasing ink strokes
    const radius = Math.max(16, Math.min(56, Math.round(Math.max(w, h) * 0.03)))
    const normalized = new Uint8Array(n)
    const hist = new Uint32Array(256)

    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - radius)
      const y1 = Math.min(h, y + radius + 1)
      const r0 = y0 * stride
      const r1 = y1 * stride
      const rowOffset = y * w
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - radius)
        const x1 = Math.min(w, x + radius + 1)
        const area = (x1 - x0) * (y1 - y0)
        const sum = integral[r1 + x1] - integral[r0 + x1] - integral[r1 + x0] + integral[r0 + x0]
        const localBg = Math.max(24, sum / area)
        // Divide out uneven shadow/lighting and push paper toward bright white
        const val = Math.min(255, Math.max(0, Math.round((gray[rowOffset + x] / localBg) * 242)))
        normalized[rowOffset + x] = val
        hist[val] += 1
      }
    }

    // Gentle percentile stretch to darken faint strokes while keeping paper pure white
    const lowTarget = Math.floor(n * 0.03)
    const highTarget = Math.floor(n * 0.72)
    let acc = 0
    let blackPt = 60
    let whitePt = 235
    let foundBlack = false
    for (let v = 0; v < 256; v++) {
      acc += hist[v]
      if (!foundBlack && acc >= lowTarget) {
        blackPt = v
        foundBlack = true
      }
      if (acc >= highTarget) {
        whitePt = v
        break
      }
    }

    const span = Math.max(28, whitePt - blackPt)
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const v = normalized[i]
      let out: number
      if (v >= whitePt) {
        out = 255
      } else if (v <= blackPt) {
        out = 0
      } else {
        const t = (v - blackPt) / span
        out = Math.round(Math.pow(t, 1.35) * 255)
      }
      px[p] = px[p + 1] = px[p + 2] = out
    }
    ctx.putImageData(imgData, 0, 0)
  } catch {
    // Tainted canvas or memory limits: keep original pixels
  }
}

/** Upscales and normalizes uneven lighting for browser Tesseract fallback. */
export async function preprocessForOcr(blob: Blob): Promise<HTMLCanvasElement> {
  const bitmap = await decodeImage(blob)
  const maxSide = 2000
  const w0 = 'width' in bitmap ? bitmap.width : 1000
  const h0 = 'height' in bitmap ? bitmap.height : 1000
  const scale = Math.min(2.0, Math.max(1, maxSide / Math.max(w0, h0)))
  const width = Math.round(w0 * scale)
  const height = Math.round(h0 * scale)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Canvas is not available on this device')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(bitmap as CanvasImageSource, 0, 0, width, height)
  enhanceCanvasIllumination(canvas)
  return canvas
}

export async function recognizeImage(
  blob: Blob,
  onProgress?: Logger,
  options?: OcrOptions,
): Promise<{ text: string; confidence: number }> {
  activeLogger = onProgress
  try {
    onProgress?.({ label: 'ocr_prepare', progress: 0.1 })
    if (isNativePlatform()) {
      if (options?.nativePath) {
        const directResult = await runNativeOcr({ path: options.nativePath }, onProgress, options)
        if (directResult && directResult.text) return directResult
      }
      const dataUrl = await blobToNativeDataUrl(blob)
      const nativeResult = await runNativeOcr({ base64: dataUrl }, onProgress, options)
      if (nativeResult && nativeResult.text) return nativeResult
    }
    const canvas = await preprocessForOcr(blob)
    const worker = await getWorker()
    const result = await worker.recognize(canvas)
    return { text: result.data.text ?? '', confidence: result.data.confidence ?? 0 }
  } finally {
    activeLogger = undefined
  }
}

export async function recognizeCanvas(
  canvas: HTMLCanvasElement,
  onProgress?: Logger,
  options?: OcrOptions,
): Promise<{ text: string; confidence: number }> {
  activeLogger = onProgress
  try {
    if (isNativePlatform()) {
      // Lossless PNG preserves crisp PDF/canvas glyphs with zero JPEG artifacts
      const dataUrl = canvas.toDataURL('image/png')
      const nativeResult = await runNativeOcr({ base64: dataUrl }, onProgress, options)
      if (nativeResult && nativeResult.text) return nativeResult
    }
    const worker = await getWorker()
    const result = await worker.recognize(canvas)
    return { text: result.data.text ?? '', confidence: result.data.confidence ?? 0 }
  } finally {
    activeLogger = undefined
  }
}

export async function disposeOcrWorker(): Promise<void> {
  if (!workerPromise) return
  try {
    const worker = await workerPromise
    await worker.terminate()
  } catch {
    // ignore
  }
  workerPromise = null
}
