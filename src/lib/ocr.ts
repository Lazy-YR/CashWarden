import Tesseract from 'tesseract.js'
import workerUrl from 'tesseract.js/dist/worker.min.js?url'
import coreUrl from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url'

export interface OcrProgress {
  label: string
  progress: number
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

/** Upscales and boosts contrast so faint thermal receipts read better. */
export async function preprocessForOcr(blob: Blob): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' }).catch(async () => {
    const url = URL.createObjectURL(blob)
    try {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve()
        img.onerror = () => reject(new Error('Could not read image'))
        img.src = url
      })
      return img as unknown as ImageBitmap
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 2000)
    }
  })
  const maxSide = 2000
  const w0 = (bitmap as ImageBitmap).width
  const h0 = (bitmap as ImageBitmap).height
  const scale = Math.min(2.2, Math.max(1, maxSide / Math.max(w0, h0)))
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
  try {
    const data = ctx.getImageData(0, 0, width, height)
    const px = data.data
    for (let i = 0; i < px.length; i += 4) {
      const gray = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]
      // Contrast stretch around mid grey to separate ink from paper
      const boosted = Math.min(255, Math.max(0, (gray - 128) * 1.35 + 140))
      px[i] = px[i + 1] = px[i + 2] = boosted
    }
    ctx.putImageData(data, 0, 0)
  } catch {
    // Tainted canvas or memory limits: continue with the original pixels
  }
  return canvas
}

export async function recognizeImage(blob: Blob, onProgress?: Logger): Promise<{ text: string; confidence: number }> {
  activeLogger = onProgress
  try {
    onProgress?.({ label: 'ocr_prepare', progress: 0 })
    const canvas = await preprocessForOcr(blob)
    const worker = await getWorker()
    const result = await worker.recognize(canvas)
    return { text: result.data.text ?? '', confidence: result.data.confidence ?? 0 }
  } finally {
    activeLogger = undefined
  }
}

export async function recognizeCanvas(canvas: HTMLCanvasElement, onProgress?: Logger): Promise<{ text: string; confidence: number }> {
  activeLogger = onProgress
  try {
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
