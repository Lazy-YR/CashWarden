import * as pdfjs from 'pdfjs-dist'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

export type { PDFDocumentProxy }

export async function loadPdfFromBytes(bytes: ArrayBuffer): Promise<PDFDocumentProxy> {
  // pdf.js may transfer the provided buffer, so always hand it a private copy.
  const copy = new Uint8Array(bytes.slice(0))
  const task = pdfjs.getDocument({ data: copy })
  return task.promise
}

async function readPageText(pdf: PDFDocumentProxy, pageNumber: number): Promise<string> {
  const page = await pdf.getPage(pageNumber)
  try {
    const content = await page.getTextContent()
    let line = ''
    for (const item of content.items) {
      if ('str' in item) {
        line += item.str
        if (item.hasEOL) line += '\n'
        else line += ' '
      }
    }
    return line.replace(/[ \t]+\n/g, '\n').replace(/[ \t]{2,}/g, ' ').trim()
  } finally {
    page.cleanup()
  }
}

export async function extractPdfText(bytes: ArrayBuffer): Promise<{ text: string; pages: number }> {
  const pdf = await loadPdfFromBytes(bytes)
  try {
    const chunks: string[] = []
    for (let i = 1; i <= pdf.numPages; i++) {
      chunks.push(await readPageText(pdf, i))
    }
    return { text: chunks.join('\n\n'), pages: pdf.numPages }
  } finally {
    await pdf.cleanup().catch(() => undefined)
  }
}

/** Extracts selectable text for each page separately so the viewer can show it offline. */
export async function extractPdfPages(bytes: ArrayBuffer): Promise<string[]> {
  const pdf = await loadPdfFromBytes(bytes)
  try {
    const pages: string[] = []
    for (let i = 1; i <= pdf.numPages; i++) {
      pages.push(await readPageText(pdf, i))
    }
    return pages
  } finally {
    await pdf.cleanup().catch(() => undefined)
  }
}

export async function renderPdfPage(
  pdf: PDFDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  scale: number,
): Promise<{ width: number; height: number; task: RenderTask | null }> {
  const page = await pdf.getPage(pageNumber)
  const viewport = page.getViewport({ scale })
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = Math.floor(viewport.width * dpr)
  canvas.height = Math.floor(viewport.height * dpr)
  const ctx = canvas.getContext('2d')
  if (!ctx) return { width: viewport.width, height: viewport.height, task: null }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  const task = page.render({ canvasContext: ctx, viewport, canvas } as Parameters<typeof page.render>[0])
  await task.promise.catch(() => undefined)
  return { width: viewport.width, height: viewport.height, task }
}

export async function renderPdfPageToCanvas(pdf: PDFDocumentProxy, pageNumber: number, targetWidth = 1400): Promise<HTMLCanvasElement> {
  const page = await pdf.getPage(pageNumber)
  const base = page.getViewport({ scale: 1 })
  const scale = Math.min(3, targetWidth / base.width)
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.floor(viewport.width)
  canvas.height = Math.floor(viewport.height)
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  await page.render({ canvasContext: ctx, viewport, canvas } as Parameters<typeof page.render>[0]).promise
  return canvas
}

export async function renderPdfToPngBlob(canvas: HTMLCanvasElement, quality = 0.72): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not render PDF page'))), 'image/png', quality)
  })
}
