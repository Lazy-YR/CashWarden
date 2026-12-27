import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Capacitor } from '@capacitor/core'
import { Camera as NativeCamera, CameraDirection } from '@capacitor/camera'
import { DocumentScanner, ResponseType, ScannerMode } from '@capgo/capacitor-document-scanner'
import {
  Camera,
  Check,
  Cloud,
  Crop,
  FileSpreadsheet,
  FileText,
  Flag,
  Image as ImageIcon,
  PenLine,
  RefreshCw,
  RotateCcw,
  RotateCw,
  ScanLine,
  Sparkles,
  Sun,
  X,
  Zap,
  ZapOff,
} from 'lucide-react'
import type { DocKind, DocMeta, RedFlag, Transaction } from '@/types'
import { extractStructuredReceiptWithAI, getAutoVisionEnabled } from '@/lib/ai'
import { isNativePlatform } from '@/lib/capacitorBridge'
import { formatDate, formatINR } from '@/lib/format'
import { parseReceipt, parseTransactionsFromRows, parseTransactionsFromText, looksLikeStatement } from '@/lib/parsers'
import { detectRedFlags } from '@/lib/redFlags'
import { enhanceCanvasIllumination, recognizeCanvas, recognizeImage } from '@/lib/ocr'
import { extractPdfText, loadPdfFromBytes, renderPdfPageToCanvas } from '@/lib/pdf'
import { readSheet, rowsToText } from '@/lib/sheets'
import { useApp } from '@/state/AppContext'
import { Button, Card, OverlayScreen, ProgressBar, Sheet, SubHeader, Wordmark, useMotionPreset } from '@/components/ui'
import { ItemForm, type ItemFormValue } from '@/components/ItemForm'
import { RedFlagCard } from '@/components/ItemCard'

export type AddMode = 'scan' | 'photo' | 'file' | 'manual'

type Step = 'pick' | 'crop' | 'processing' | 'review-item' | 'review-statement' | 'done' | 'error'

interface CropRect {
  x: number
  y: number
  w: number
  h: number
}

interface ScannedPageInput {
  file: File
  nativePath?: string
}

type DragHandle = 'nw' | 'ne' | 'sw' | 'se' | 'move'

const FULL_CROP: CropRect = { x: 0, y: 0, w: 1, h: 1 }

const DOC_KIND_BY_NAME = (name: string, mime: string): DocKind => {
  const lower = name.toLowerCase()
  if (mime.startsWith('image/') || /\.(jpe?g|png|webp|heic|bmp|gif)$/.test(lower)) return 'image'
  if (mime === 'application/pdf' || lower.endsWith('.pdf')) return 'pdf'
  if (/\.(csv|xlsx|xls)$/.test(lower) || /sheet|excel|csv/.test(mime)) return 'sheet'
  return 'other'
}

function emptyDraft(): ItemFormValue {
  return { category: 'warranty', title: '', documentIds: [], redFlags: [], ocrText: '' }
}

function draftFromParsed(
  parsed: ReturnType<typeof parseReceipt>,
  docIds?: string[],
  fileName?: string,
): ItemFormValue {
  const fallbackName = fileName ? fileName.replace(/\.[^.]+$/, '') : ''
  const titleCandidate = parsed.title && parsed.title !== 'Scanned bill' ? parsed.title : fallbackName || parsed.title || ''
  return {
    category: parsed.category,
    title: titleCandidate,
    brand: parsed.brand,
    store: parsed.store,
    amount: parsed.amount,
    purchaseDate: parsed.purchaseDate,
    expiryDate: parsed.expiryDate,
    cycle: parsed.cycle,
    balance: parsed.balance,
    code: parsed.code,
    serial: parsed.serial,
    supportPhone: parsed.supportPhone,
    supportEmail: parsed.supportEmail,
    notes: parsed.notes,
    redFlags: parsed.redFlags,
    ocrText: parsed.ocrText,
    documentIds: docIds ?? [],
  }
}

async function decodeImageForEdit(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(async () => {
    const url = URL.createObjectURL(file)
    try {
      const img = new Image()
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve()
        img.onerror = () => reject(new Error('Could not load image'))
        img.src = url
      })
      return img
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 2000)
    }
  })
}

async function renderRotatedCanvas(file: Blob, rotation: number, maxSide = 2200, enhanceInk = false): Promise<HTMLCanvasElement> {
  const img = await decodeImageForEdit(file)
  const w0 = 'width' in img ? img.width : 1000
  const h0 = 'height' in img ? img.height : 1000
  const scale = Math.min(1, maxSide / Math.max(w0, h0))
  const sw = Math.max(1, Math.round(w0 * scale))
  const sh = Math.max(1, Math.round(h0 * scale))

  const swap = rotation === 90 || rotation === 270
  const canvas = document.createElement('canvas')
  canvas.width = swap ? sh : sw
  canvas.height = swap ? sw : sh
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate((rotation * Math.PI) / 180)
  ctx.drawImage(img as CanvasImageSource, -sw / 2, -sh / 2, sw, sh)
  if (enhanceInk) enhanceCanvasIllumination(canvas)
  return canvas
}

async function cropAndRotateFile(file: File, rotation: number, crop: CropRect, enhanceInk = false): Promise<File> {
  const unchanged =
    rotation === 0 &&
    !enhanceInk &&
    crop.x <= 0.005 &&
    crop.y <= 0.005 &&
    crop.w >= 0.99 &&
    crop.h >= 0.99
  // Skip re-encoding completely when the user didn't modify the image (zero JPEG generation loss)
  if (unchanged) return file

  const rotated = await renderRotatedCanvas(file, rotation, 2400, false)
  const sx = Math.max(0, Math.round(crop.x * rotated.width))
  const sy = Math.max(0, Math.round(crop.y * rotated.height))
  const sw = Math.max(32, Math.min(rotated.width - sx, Math.round(crop.w * rotated.width)))
  const sh = Math.max(32, Math.min(rotated.height - sy, Math.round(crop.h * rotated.height)))

  const out = document.createElement('canvas')
  out.width = sw
  out.height = sh
  const ctx = out.getContext('2d')
  if (!ctx) return file
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, sw, sh)
  ctx.drawImage(rotated, sx, sy, sw, sh, 0, 0, sw, sh)
  if (enhanceInk) enhanceCanvasIllumination(out)

  // Save enhanced monochrome scans as lossless PNG (smaller & razor sharp), normal photos as high-quality JPEG
  const outMime = enhanceInk ? 'image/png' : 'image/jpeg'
  const outExt = enhanceInk ? 'png' : 'jpg'
  const blob = await new Promise<Blob | null>((resolve) =>
    out.toBlob((b) => resolve(b), outMime, enhanceInk ? undefined : 0.95),
  )
  if (!blob) return file
  const baseName = file.name ? file.name.replace(/\.[^.]+$/, '') : 'Scan'
  return new File([blob], `${baseName}.${outExt}`, { type: outMime })
}

export function AddFlow({
  initial,
  onClose,
}: {
  initial: { mode?: AddMode; sharedText?: string }
  onClose: () => void
}) {
  const { data, t, language, addDocument, updateDocument, saveItem, importTransactions, toast } = useApp()
  const { pop } = useMotionPreset()
  const hasCloudKey = data.ai.apiKey.trim().length > 0

  const [step, setStep] = useState<Step>(initial.sharedText || initial.mode === 'manual' ? 'review-item' : 'pick')
  const [manualMode, setManualMode] = useState(initial.mode === 'manual' && !initial.sharedText)
  const [draft, setDraft] = useState<ItemFormValue>(() => {
    if (initial.sharedText) {
      const parsed = parseReceipt(initial.sharedText, '')
      return { ...draftFromParsed(parsed), title: parsed.title === 'Scanned bill' ? '' : parsed.title }
    }
    return emptyDraft()
  })
  const [formKey, setFormKey] = useState(0)
  const [documents, setDocuments] = useState<DocMeta[]>([])
  const [lastImageFiles, setLastImageFiles] = useState<File[]>([])
  const [visionBusy, setVisionBusy] = useState(false)
  const [visionUsed, setVisionUsed] = useState(false)
  const [statementDoc, setStatementDoc] = useState<DocMeta | null>(null)
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [progress, setProgress] = useState<{ label: string; value: number; customText?: string }>({ label: 'processing', value: 0 })
  const [errorText, setErrorText] = useState('')
  const [saving, setSaving] = useState(false)
  const [importing, setImporting] = useState(false)
  const [doneTitle, setDoneTitle] = useState('')
  const [doneDetail, setDoneDetail] = useState('')

  // Crop, Rotate & Local Illumination Enhancement state (for gallery imports & camera fallback)
  const [pendingImage, setPendingImage] = useState<File | null>(null)
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(0)
  const [enhanceInk, setEnhanceInk] = useState(false)
  const [crop, setCrop] = useState<CropRect>(FULL_CROP)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [croppingBusy, setCroppingBusy] = useState(false)
  const cropBoxRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<{ handle: DragHandle; startX: number; startY: number; startCrop: CropRect } | null>(null)

  // Web fallback camera state
  const [cameraOpen, setCameraOpen] = useState(initial.mode === 'scan' && !isNativePlatform())
  const [cameraError, setCameraError] = useState(false)
  const [torchSupported, setTorchSupported] = useState(false)
  const [torchOn, setTorchOn] = useState(false)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const photoInputRef = useRef<HTMLInputElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const cameraInputRef = useRef<HTMLInputElement | null>(null)
  const autoTriggered = useRef(false)

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    setTorchOn(false)
    setTorchSupported(false)
    if (videoRef.current) videoRef.current.srcObject = null
  }, [])

  const openCropEditor = useCallback((file: File) => {
    setCameraOpen(false)
    setPendingImage(file)
    setRotation(0)
    setEnhanceInk(false)
    setCrop(FULL_CROP)
    setStep('crop')
  }, [])

  const setProgressState = (label: string, value: number, customText?: string) => setProgress({ label, value, customText })

  /**
   * Processes one or more scanned/picked images:
   * - If Tier 2 Auto-Vision is enabled and online, runs direct structured Vision extraction first.
   * - Otherwise (or offline) runs native ML Kit OCR across all pages with zero double-JPEG compression.
   */
  const processImages = useCallback(
    async (pages: ScannedPageInput[]) => {
      if (!pages.length) return
      setCameraOpen(false)
      setStep('processing')
      setVisionUsed(false)
      setErrorText('')
      setProgress({ label: 'ocr_prepare', value: 0.06 })

      const files = pages.map((p) => p.file)
      setLastImageFiles(files)

      try {
        const useAutoVision = hasCloudKey && getAutoVisionEnabled() && (typeof navigator === 'undefined' || navigator.onLine !== false)
        let visionResult: { draft: ReturnType<typeof parseReceipt>; text: string } | null = null

        if (useAutoVision) {
          try {
            setProgressState('ocr_reading', 0.35, 'Reading bill with Tier 2 Cloud Vision...')
            visionResult = await extractStructuredReceiptWithAI(data.ai, files)
            setProgressState('tx_parse', 0.85, 'Structuring extracted fields...')
          } catch (err) {
            console.warn('[CashWarden] Auto-Vision unavailable, falling back to offline ML Kit OCR', err)
            visionResult = null
          }
        }

        let combinedText = ''
        if (visionResult) {
          combinedText = visionResult.text
        } else {
          const textParts: string[] = []
          for (let i = 0; i < pages.length; i++) {
            const p = pages[i]
            const baseProgress = 0.1 + (i / pages.length) * 0.72
            const slice = 0.72 / pages.length
            const { text } = await recognizeImage(
              p.file,
              (prog) =>
                setProgress({
                  label: prog.label,
                  value: baseProgress + prog.progress * slice,
                  customText: pages.length > 1 ? `Reading page ${i + 1} of ${pages.length}...` : undefined,
                }),
              { nativePath: p.nativePath, language },
            )
            if (text.trim()) {
              textParts.push(pages.length > 1 ? `--- Page ${i + 1} ---\n${text.trim()}` : text.trim())
            }
          }
          combinedText = textParts.join('\n\n')
        }

        setProgressState('tx_parse', 0.9)
        const parsed = visionResult ? visionResult.draft : parseReceipt(combinedText, '')
        const flags = parsed.redFlags.length ? parsed.redFlags : detectRedFlags(combinedText)

        const savedDocs: DocMeta[] = []
        for (let i = 0; i < files.length; i++) {
          const f = files[i]
          const defaultName =
            files.length > 1
              ? `Scan ${new Date().toLocaleDateString('en-IN')} (Page ${i + 1}).jpg`
              : `Scan ${new Date().toLocaleDateString('en-IN')}.jpg`
          const name = f.name && f.name !== 'image' ? f.name : defaultName
          const doc = await addDocument({
            file: f,
            name,
            mime: f.type || 'image/jpeg',
            kind: 'image',
            text: i === 0 ? combinedText : '',
            redFlags: i === 0 ? flags : undefined,
            source: 'scan',
          })
          savedDocs.push(doc)
        }
        setDocuments(savedDocs)

        const primaryDoc = savedDocs[0]
        const txs = parseTransactionsFromText(combinedText, { id: primaryDoc.id, name: primaryDoc.name })
        if (!visionResult && looksLikeStatement(combinedText, txs.length, 'image') && txs.length > 0) {
          setStatementDoc(primaryDoc)
          setTransactions(txs)
          setManualMode(false)
          setStep('review-statement')
          return
        }

        setVisionUsed(Boolean(visionResult))
        setDraft(
          draftFromParsed(
            parsed,
            savedDocs.map((d) => d.id),
            primaryDoc.name,
          ),
        )
        setFormKey((k) => k + 1)
        setManualMode(false)
        setStep('review-item')
      } catch (err) {
        console.error('[v0] Image processing failed', err)
        setErrorText(t('process_failed'))
        setStep('error')
      }
    },
    [addDocument, data.ai, hasCloudKey, language, t],
  )

  useEffect(() => {
    if (!pendingImage || step !== 'crop') {
      setPreviewUrl(null)
      return
    }
    let alive = true
    let objectUrl: string | null = null
    ;(async () => {
      try {
        const canvas = await renderRotatedCanvas(pendingImage, rotation, 1200, enhanceInk)
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.9))
        if (!alive || !blob) return
        objectUrl = URL.createObjectURL(blob)
        setPreviewUrl(objectUrl)
      } catch (err) {
        console.warn('[CashWarden] Preview render failed', err)
      }
    })()
    return () => {
      alive = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [pendingImage, rotation, enhanceInk, step])

  /**
   * Launches Google ML Kit Document Scanner on Android (VisionKit on iOS):
   * Automatic edge detection, perspective flattening, stain/finger removal, and multi-page scanning.
   * Falls back cleanly to @capacitor/camera if the scanner is unsupported on a device.
   */
  const launchNativeScanner = useCallback(async () => {
    if (!isNativePlatform()) {
      setCameraOpen(true)
      return
    }

    try {
      const scanResult = await DocumentScanner.scanDocument({
        responseType: ResponseType.ImageFilePath,
        maxNumDocuments: 5,
        letUserAdjustCrop: true,
        scannerMode: ScannerMode.Full,
      })

      if (scanResult?.status === 'cancel') return

      const paths = scanResult?.scannedImages ?? []
      if (paths.length > 0) {
        const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
        const pages: ScannedPageInput[] = []
        for (let i = 0; i < paths.length; i++) {
          const nativePath = paths[i]
          const webSrc = Capacitor.convertFileSrc(nativePath)
          const res = await fetch(webSrc)
          const blob = await res.blob()
          const fileName = paths.length > 1 ? `Bill ${stamp} p${i + 1}.jpg` : `Bill ${stamp}.jpg`
          const file = new File([blob], fileName, { type: blob.type || 'image/jpeg' })
          pages.push({ file, nativePath })
        }
        void processImages(pages)
        return
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? '')
      if (/cancel|dismiss|abort/i.test(msg)) return
      console.warn('[CashWarden] ML Kit Document Scanner unavailable, falling back to native camera', err)
    }

    // Fallback to native hardware camera + in-app Crop & Rotate
    try {
      const photo = await NativeCamera.takePhoto({
        quality: 95,
        saveToGallery: false,
        cameraDirection: CameraDirection.Rear,
      })
      if (!photo?.webPath) return
      const res = await fetch(photo.webPath)
      const blob = await res.blob()
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
      const file = new File([blob], `Bill ${stamp}.jpg`, { type: blob.type || 'image/jpeg' })
      openCropEditor(file)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? '')
      if (!/cancel|dismiss|abort/i.test(msg)) {
        console.warn('[CashWarden] Native camera fallback', err)
        setCameraOpen(true)
      }
    }
  }, [openCropEditor, processImages])

  useEffect(() => {
    if (!cameraOpen) {
      stopStream()
      return
    }
    let cancelled = false
    setCameraError(false)
    ;(async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('No camera API')
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        })
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }
        streamRef.current = stream
        const track = stream.getVideoTracks()[0]
        const caps = track?.getCapabilities?.() as MediaTrackCapabilities & { torch?: boolean }
        if (caps?.torch) setTorchSupported(true)
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play().catch(() => undefined)
        }
      } catch (err) {
        console.warn('[v0] Camera unavailable', err)
        if (!cancelled) setCameraError(true)
      }
    })()
    return () => {
      cancelled = true
      stopStream()
    }
  }, [cameraOpen, stopStream])

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0]
    if (!track) return
    const next = !torchOn
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] })
      setTorchOn(next)
    } catch {
      setTorchSupported(false)
    }
  }

  useEffect(() => {
    if (autoTriggered.current) return
    autoTriggered.current = true
    if (initial.mode === 'scan' && isNativePlatform()) {
      const timer = setTimeout(() => void launchNativeScanner(), 120)
      return () => clearTimeout(timer)
    }
    if (initial.mode === 'photo') {
      const timer = setTimeout(() => photoInputRef.current?.click(), 120)
      return () => clearTimeout(timer)
    }
    if (initial.mode === 'file') {
      const timer = setTimeout(() => fileInputRef.current?.click(), 120)
      return () => clearTimeout(timer)
    }
  }, [initial.mode, launchNativeScanner])

  useEffect(() => () => stopStream(), [stopStream])

  const processFile = useCallback(
    async (file: File) => {
      const kind = DOC_KIND_BY_NAME(file.name, file.type || '')
      if (kind === 'image') {
        await processImages([{ file }])
        return
      }

      setCameraOpen(false)
      setStep('processing')
      setVisionUsed(false)
      setLastImageFiles([])
      setErrorText('')
      setProgress({ label: 'processing', value: 0.04 })
      try {
        if (kind === 'other') {
          setErrorText(t('process_failed'))
          setStep('error')
          return
        }

        if (kind === 'pdf') {
          setProgressState('pdf_reading', 0.2)
          const bytes = await file.arrayBuffer()
          let { text, pages } = await extractPdfText(bytes)
          if (text.replace(/\s/g, '').length < 24) {
            // Scanned image PDF: OCR up to the first 5 pages so totals & buried fine print are captured
            setProgressState('ocr_prepare', 0.28)
            let pdfDoc: Awaited<ReturnType<typeof loadPdfFromBytes>> | null = null
            try {
              pdfDoc = await loadPdfFromBytes(bytes)
              const pageLimit = Math.min(pages || pdfDoc.numPages || 1, 5)
              const ocrParts: string[] = []
              for (let pageNum = 1; pageNum <= pageLimit; pageNum++) {
                const startP = 0.28 + ((pageNum - 1) / pageLimit) * 0.58
                const sliceP = 0.58 / pageLimit
                setProgressState('ocr_reading', startP, pageLimit > 1 ? `Reading PDF page ${pageNum} of ${pageLimit}...` : undefined)
                const canvas = await renderPdfPageToCanvas(pdfDoc, pageNum, 1800)
                const ocr = await recognizeCanvas(
                  canvas,
                  (p) =>
                    setProgress({
                      label: p.label,
                      value: startP + p.progress * sliceP,
                      customText: pageLimit > 1 ? `Reading PDF page ${pageNum} of ${pageLimit}...` : undefined,
                    }),
                  { language },
                )
                if (ocr.text.trim()) {
                  ocrParts.push(pageLimit > 1 ? `--- Page ${pageNum} ---\n${ocr.text.trim()}` : ocr.text.trim())
                }
              }
              const joined = ocrParts.join('\n\n')
              if (joined.trim().length > text.trim().length) text = joined
            } catch (err) {
              console.warn('[v0] Scanned PDF OCR failed', err)
            } finally {
              pdfDoc?.cleanup().catch(() => undefined)
            }
          }
          setProgressState('tx_parse', 0.92)
          const flags = detectRedFlags(text)
          const doc = await addDocument({ file, name: file.name || 'Document.pdf', mime: 'application/pdf', kind: 'pdf', text, redFlags: flags, pages, source: 'pdf' })
          setDocuments([doc])
          const txs = parseTransactionsFromText(text, { id: doc.id, name: doc.name })
          if (looksLikeStatement(text, txs.length, 'pdf') && txs.length > 0) {
            setStatementDoc(doc)
            setTransactions(txs)
            setManualMode(false)
            setStep('review-statement')
          } else {
            const parsed = parseReceipt(text, doc.name.replace(/\.[^.]+$/, ''))
            setDraft(draftFromParsed(parsed, [doc.id], doc.name))
            setFormKey((k) => k + 1)
            setManualMode(false)
            setStep('review-item')
          }
          return
        }

        // Spreadsheet
        setProgressState('sheet_reading', 0.3)
        const bytes = await file.arrayBuffer()
        const parsedSheet = readSheet(bytes, { name: file.name, mime: file.type })
        const text = rowsToText(parsedSheet.rows)
        const flags = detectRedFlags(text)
        const doc = await addDocument({
          file,
          name: file.name || 'Statement.xlsx',
          mime: file.type || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          kind: 'sheet',
          text,
          redFlags: flags,
          source: 'sheet',
        })
        setDocuments([doc])
        setProgressState('tx_parse', 0.9)
        const txs = parseTransactionsFromRows(parsedSheet.rows, { id: doc.id, name: doc.name })
        setStatementDoc(doc)
        setTransactions(txs)
        setManualMode(false)
        setStep('review-statement')
      } catch (err) {
        console.error('[v0] File processing failed', err)
        setErrorText(t('process_failed'))
        setStep('error')
      }
    },
    [addDocument, language, processImages, t],
  )

  const handleVisionReread = async () => {
    if (!lastImageFiles.length || !hasCloudKey) return
    setVisionBusy(true)
    try {
      const { draft: parsed, text: visionText } = await extractStructuredReceiptWithAI(data.ai, lastImageFiles)
      const docIds = documents.length ? documents.map((d) => d.id) : (draft.documentIds ?? [])
      const docName = documents[0]?.name
      setDraft((prev) => ({
        ...prev,
        ...draftFromParsed(parsed, docIds, docName),
        documentIds: docIds,
      }))
      setFormKey((k) => k + 1)
      setVisionUsed(true)
      if (docIds[0]) {
        await updateDocument(docIds[0], { text: visionText, redFlags: parsed.redFlags })
      }
      toast('Smart-read complete with Tier 2 Cloud Vision')
    } catch (err) {
      toast(t('tier3_cloud_failed', { error: err instanceof Error ? err.message : 'error' }), 'error')
    } finally {
      setVisionBusy(false)
    }
  }

  const handleFileInput = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const kind = DOC_KIND_BY_NAME(file.name, file.type || '')
    if (kind === 'image') {
      openCropEditor(file)
    } else {
      void processFile(file)
    }
  }

  const takePhoto = async () => {
    const video = videoRef.current
    if (!video || !video.videoWidth) return
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.95))
    if (!blob) return
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
    const file = new File([blob], `Bill ${stamp}.jpg`, { type: 'image/jpeg' })
    stopStream()
    openCropEditor(file)
  }

  const startCropDrag = (handle: DragHandle) => (e: React.PointerEvent<HTMLElement>) => {
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { handle, startX: e.clientX, startY: e.clientY, startCrop: { ...crop } }
  }

  const moveCropDrag = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current
    const box = cropBoxRef.current
    if (!drag || !box) return
    const rect = box.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const dx = (e.clientX - drag.startX) / rect.width
    const dy = (e.clientY - drag.startY) / rect.height
    const s = drag.startCrop
    const MIN = 0.16
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

    if (drag.handle === 'move') {
      setCrop({
        x: clamp(s.x + dx, 0, 1 - s.w),
        y: clamp(s.y + dy, 0, 1 - s.h),
        w: s.w,
        h: s.h,
      })
      return
    }

    let left = s.x
    let top = s.y
    let right = s.x + s.w
    let bottom = s.y + s.h

    if (drag.handle === 'nw' || drag.handle === 'sw') left = clamp(s.x + dx, 0, right - MIN)
    if (drag.handle === 'ne' || drag.handle === 'se') right = clamp(s.x + s.w + dx, left + MIN, 1)
    if (drag.handle === 'nw' || drag.handle === 'ne') top = clamp(s.y + dy, 0, bottom - MIN)
    if (drag.handle === 'sw' || drag.handle === 'se') bottom = clamp(s.y + s.h + dy, top + MIN, 1)

    setCrop({ x: left, y: top, w: right - left, h: bottom - top })
  }

  const endCropDrag = () => {
    dragRef.current = null
  }

  const confirmCropAndScan = async () => {
    if (!pendingImage) return
    setCroppingBusy(true)
    try {
      const edited = await cropAndRotateFile(pendingImage, rotation, crop, enhanceInk)
      setPendingImage(null)
      void processImages([{ file: edited }])
    } catch (err) {
      console.warn('[CashWarden] Crop failed, scanning original', err)
      const fallback = pendingImage
      setPendingImage(null)
      void processImages([{ file: fallback }])
    } finally {
      setCroppingBusy(false)
    }
  }

  const resetFlow = () => {
    setDraft(emptyDraft())
    setFormKey((k) => k + 1)
    setDocuments([])
    setLastImageFiles([])
    setVisionUsed(false)
    setStatementDoc(null)
    setTransactions([])
    setPendingImage(null)
    setRotation(0)
    setEnhanceInk(false)
    setCrop(FULL_CROP)
    setErrorText('')
    setManualMode(false)
    setDoneTitle('')
    setDoneDetail('')
    setStep('pick')
    setCameraOpen(false)
  }

  const handleSaveItem = async (value: ItemFormValue) => {
    setSaving(true)
    try {
      const docIds = value.documentIds ?? []
      const saved = await saveItem({
        id: value.id ?? '',
        category: value.category,
        title: value.title,
        brand: value.brand,
        store: value.store,
        amount: value.amount,
        serial: value.serial,
        model: value.model,
        purchaseDate: value.purchaseDate,
        expiryDate: value.expiryDate,
        cycle: value.cycle,
        balance: value.balance,
        code: value.code,
        supportPhone: value.supportPhone,
        supportEmail: value.supportEmail,
        notes: value.notes,
        reminderLeadDays: value.reminderLeadDays,
        status: value.status ?? 'active',
        statusAt: value.statusAt,
        ocrText: value.ocrText,
        redFlags: value.redFlags,
        documentIds: docIds,
        reminderFiredFor: value.reminderFiredFor,
        createdAt: value.createdAt,
      })
      for (const docId of docIds) {
        await updateDocument(docId, { linkedItemId: saved.id, redFlags: undefined })
      }
      toast(t('saved_ok'))
      setDoneTitle(t('saved_ok'))
      setDoneDetail(saved.title)
      setStep('done')
    } catch (err) {
      console.error('[v0] Saving item failed', err)
      toast(t('process_failed'), 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleImport = async () => {
    if (!transactions.length) return
    setImporting(true)
    try {
      const result = await importTransactions(transactions)
      if (result.added === 0) {
        toast(t('statement_already'))
        setDoneTitle(t('statement_already'))
      } else {
        toast(t('statement_imported', { n: result.added }))
        setDoneTitle(t('statement_imported', { n: result.added }))
        if (result.alerts.length) {
          setTimeout(() => toast(t('alerts_found', { n: result.alerts.length })), 700)
          setDoneDetail(t('alerts_found', { n: result.alerts.length }))
        }
      }
      setStep('done')
    } catch (err) {
      console.error('[v0] Import failed', err)
      toast(t('process_failed'), 'error')
    } finally {
      setImporting(false)
    }
  }

  const flags: RedFlag[] = useMemo(() => draft.redFlags ?? [], [draft.redFlags])
  const stepTitle = manualMode ? t('add_manual') : step === 'review-statement' ? t('statement_title') : t('review_title')

  const header =
    step === 'pick' || step === 'crop' || step === 'processing' || step === 'done' ? null : (
      <SubHeader
        title={stepTitle}
        onBack={() => {
          if (step === 'review-statement' || step === 'review-item') {
            resetFlow()
          } else {
            setStep('pick')
          }
        }}
      />
    )

  const picker = (
    <div className="screen-scroll px-5" style={{ paddingTop: 'max(16px, env(safe-area-inset-top))', paddingBottom: 'max(24px, env(safe-area-inset-bottom))' }}>
      <div className="flex items-center justify-between">
        <Wordmark className="text-[1.3125rem]" />
        <button
          type="button"
          onClick={onClose}
          aria-label={t('close')}
          className="flex h-11 w-11 items-center justify-center rounded-full text-fg-soft transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <X className="h-5 w-5" />
        </button>
      </div>
      <h1 className="mt-4 text-[1.375rem] font-extrabold tracking-tight text-fg">{t('add_title')}</h1>
      <div className="mt-4 space-y-2.5">
        <PickOption
          icon={<ScanLine className="h-5 w-5" />}
          title={t('add_scan')}
          subtitle={t('add_scan_sub')}
          onClick={() => {
            setManualMode(false)
            void launchNativeScanner()
          }}
        />
        <PickOption
          icon={<ImageIcon className="h-5 w-5" />}
          title={t('add_photo')}
          subtitle={t('add_photo_sub')}
          onClick={() => photoInputRef.current?.click()}
        />
        <PickOption
          icon={<FileSpreadsheet className="h-5 w-5" />}
          title={t('add_file')}
          subtitle={t('add_file_sub')}
          onClick={() => fileInputRef.current?.click()}
        />
        <PickOption
          icon={<PenLine className="h-5 w-5" />}
          title={t('add_manual')}
          subtitle={t('add_manual_sub')}
          onClick={() => {
            setDraft(emptyDraft())
            setFormKey((k) => k + 1)
            setDocuments([])
            setLastImageFiles([])
            setManualMode(true)
            setStep('review-item')
          }}
        />
      </div>
      <p className="mt-5 flex items-center justify-center gap-1.5 text-center text-[0.75rem] text-muted">
        <FileText className="h-3.5 w-3.5" />
        JPG, PNG, WEBP, PDF, CSV, XLSX
      </p>
    </div>
  )

  const cropEditor = (
    <div className="flex min-h-0 flex-1 flex-col bg-black text-white">
      <div
        className="flex items-center justify-between px-4 pb-2"
        style={{ paddingTop: 'max(12px, env(safe-area-inset-top))' }}
      >
        <button
          type="button"
          onClick={resetFlow}
          aria-label={t('cancel')}
          className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white"
        >
          <X className="h-5 w-5" />
        </button>
        <div className="text-center">
          <p className="text-[0.9375rem] font-bold">Crop &amp; Rotate</p>
          <p className="text-[0.75rem] text-white/70">Use Enhance Ink for shadows, faint pencil, or thermal bills</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setRotation(0)
            setEnhanceInk(false)
            setCrop(FULL_CROP)
          }}
          className="rounded-full bg-white/10 px-3 py-1.5 text-[0.75rem] font-semibold text-white"
        >
          Reset
        </button>
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4">
        {previewUrl ? (
          <div ref={cropBoxRef} className="relative inline-block max-h-full max-w-full select-none touch-none">
            <img
              src={previewUrl}
              alt="Bill preview"
              draggable={false}
              className="block max-h-[58vh] max-w-full rounded-lg object-contain"
            />
            <div
              onPointerDown={startCropDrag('move')}
              onPointerMove={moveCropDrag}
              onPointerUp={endCropDrag}
              onPointerCancel={endCropDrag}
              style={{
                left: `${crop.x * 100}%`,
                top: `${crop.y * 100}%`,
                width: `${crop.w * 100}%`,
                height: `${crop.h * 100}%`,
                boxShadow: '0 0 0 9999px rgba(0,0,0,0.55)',
              }}
              className="absolute border-2 border-[#C8A24A] touch-none"
            >
              <div className="pointer-events-none absolute inset-x-0 top-1/3 border-t border-white/25" />
              <div className="pointer-events-none absolute inset-x-0 top-2/3 border-t border-white/25" />
              <div className="pointer-events-none absolute inset-y-0 left-1/3 border-l border-white/25" />
              <div className="pointer-events-none absolute inset-y-0 left-2/3 border-l border-white/25" />

              {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => {
                const posCls =
                  corner === 'nw'
                    ? '-left-3 -top-3'
                    : corner === 'ne'
                      ? '-right-3 -top-3'
                      : corner === 'sw'
                        ? '-bottom-3 -left-3'
                        : '-bottom-3 -right-3'
                return (
                  <button
                    key={corner}
                    type="button"
                    aria-label={`Adjust ${corner} corner`}
                    onPointerDown={startCropDrag(corner)}
                    onPointerMove={moveCropDrag}
                    onPointerUp={endCropDrag}
                    onPointerCancel={endCropDrag}
                    className={`absolute ${posCls} flex h-8 w-8 items-center justify-center touch-none`}
                  >
                    <span className="h-4 w-4 rounded-full border-2 border-white bg-[#C8A24A] shadow" />
                  </button>
                )
              })}
            </div>
          </div>
        ) : (
          <RefreshCw className="h-7 w-7 animate-cw-spin text-white/70" />
        )}
      </div>

      <div
        className="border-t border-white/10 bg-black/90 px-5 pt-3"
        style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}
      >
        <div className="mb-3 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => {
              setRotation((r) => (((r + 270) % 360) as 0 | 90 | 180 | 270))
              setCrop(FULL_CROP)
            }}
            className="flex items-center gap-1.5 rounded-full bg-white/12 px-3.5 py-2 text-[0.78125rem] font-semibold text-white active:scale-95"
          >
            <RotateCcw className="h-4 w-4" />
            Left
          </button>
          <button
            type="button"
            onClick={() => {
              setRotation((r) => (((r + 90) % 360) as 0 | 90 | 180 | 270))
              setCrop(FULL_CROP)
            }}
            className="flex items-center gap-1.5 rounded-full bg-white/12 px-3.5 py-2 text-[0.78125rem] font-semibold text-white active:scale-95"
          >
            <RotateCw className="h-4 w-4" />
            Right
          </button>
          <button
            type="button"
            onClick={() => setEnhanceInk((v) => !v)}
            className={`flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[0.78125rem] font-semibold active:scale-95 ${
              enhanceInk ? 'bg-[#C8A24A] text-black' : 'bg-white/12 text-white'
            }`}
          >
            <Sun className="h-4 w-4" />
            {enhanceInk ? 'Ink Enhanced' : 'Enhance Ink'}
          </button>
        </div>

        <Button size="lg" className="w-full" onClick={() => void confirmCropAndScan()} disabled={croppingBusy || !previewUrl}>
          {croppingBusy ? <RefreshCw className="h-4 w-4 animate-cw-spin" /> : <Crop className="h-4 w-4" />}
          Scan &amp; Read
        </Button>
      </div>
    </div>
  )

  const cameraLayer = (
    <AnimatePresence>
      {cameraOpen ? (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className="absolute inset-0 z-[70] flex flex-col bg-fg"
        >
          <div className="flex items-center justify-between px-4 pb-2 text-bg" style={{ paddingTop: 'max(12px, env(safe-area-inset-top))' }}>
            <button
              type="button"
              onClick={() => {
                stopStream()
                setCameraOpen(false)
              }}
              aria-label={t('close')}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-overlay text-bg"
            >
              <X className="h-5 w-5" />
            </button>
            <div className="text-center">
              <p className="text-[0.875rem] font-bold text-bg">{t('camera_title')}</p>
              <p className="text-[0.75rem] text-bg/70">{t('camera_hint')}</p>
            </div>
            {torchSupported ? (
              <button
                type="button"
                onClick={() => void toggleTorch()}
                aria-label="Toggle flash"
                className="flex h-11 w-11 items-center justify-center rounded-full bg-overlay text-bg"
              >
                {torchOn ? <Zap className="h-5 w-5 text-[#C8A24A]" /> : <ZapOff className="h-5 w-5" />}
              </button>
            ) : (
              <span className="h-11 w-11" />
            )}
          </div>

          <div className="relative mx-4 flex-1 overflow-hidden rounded-[24px] bg-black">
            {!cameraError ? (
              <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
                <Camera className="h-8 w-8 text-bg/70" />
                <p className="text-[0.84375rem] leading-relaxed text-bg">{t('camera_unavailable')}</p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setCameraOpen(false)
                    cameraInputRef.current?.click()
                  }}
                >
                  {t('take_photo')}
                </Button>
              </div>
            )}
          </div>

          <div className="flex items-center justify-center gap-6 px-4 py-5" style={{ paddingBottom: 'max(20px, env(safe-area-inset-bottom))' }}>
            <button
              type="button"
              onClick={() => {
                stopStream()
                setCameraOpen(false)
                photoInputRef.current?.click()
              }}
              aria-label={t('choose_photo')}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-overlay text-bg"
            >
              <ImageIcon className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => void takePhoto()}
              disabled={cameraError}
              aria-label={t('take_photo')}
              className="flex h-[72px] w-[72px] items-center justify-center rounded-full border-4 border-bg/85 bg-accent text-accent-ink transition active:scale-95 disabled:opacity-40"
            >
              <Camera className="h-7 w-7" />
            </button>
            <span className="h-11 w-11" />
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  )

  return (
    <OverlayScreen>
      <input ref={photoInputRef} type="file" accept="image/*" className="sr-only" onChange={handleFileInput} />
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.csv,.xlsx,.xls,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
        className="sr-only"
        onChange={handleFileInput}
      />
      <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" className="sr-only" onChange={handleFileInput} />

      {step === 'pick' ? picker : null}

      {step === 'crop' ? cropEditor : null}

      {step === 'processing' ? (
        <div className="flex flex-1 flex-col items-center justify-center px-8 text-center" role="status" aria-live="polite">
          <div className="flex h-16 w-16 items-center justify-center rounded-[22px] bg-accent-soft text-accent-text">
            <RefreshCw className="h-7 w-7 animate-cw-spin" />
          </div>
          <h2 className="mt-5 text-[1.125rem] font-bold tracking-tight text-fg">{t('processing')}</h2>
          <p className="mt-1.5 text-[0.8125rem] text-muted">{progress.customText || t(progress.label)}</p>
          <div className="mt-5 w-full max-w-[260px]">
            <ProgressBar value={progress.value} />
          </div>
        </div>
      ) : null}

      {step === 'error' ? (
        <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-[22px] bg-danger-soft text-danger">
            <FileText className="h-7 w-7" />
          </div>
          <h2 className="mt-4 text-balance text-[1.0625rem] font-bold leading-snug text-fg">{errorText || t('process_failed')}</h2>
          <div className="mt-5 flex w-full max-w-[260px] flex-col gap-2">
            <Button size="lg" onClick={resetFlow}>
              {t('try_again')}
            </Button>
            <Button size="lg" variant="ghost" onClick={onClose}>
              {t('close')}
            </Button>
          </div>
        </div>
      ) : null}

      {step === 'review-item' ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {header}
          <div className="screen-scroll px-5 pb-8">
            {!manualMode ? (
              <p className="mb-3 text-pretty text-[0.8125rem] leading-relaxed text-muted">{t('review_sub')}</p>
            ) : (
              <p className="mb-3 text-pretty text-[0.8125rem] leading-relaxed text-muted">{t('add_manual_sub')}</p>
            )}

            {documents.length > 0 || visionUsed ? (
              <div className="mb-3 flex flex-wrap gap-2">
                {documents.map((doc) => (
                  <span key={doc.id} className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-accent-soft px-3 py-1.5 text-[0.75rem] font-semibold text-accent-text">
                    <FileText className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{doc.name}</span>
                  </span>
                ))}
                {visionUsed ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-success-soft px-3 py-1.5 text-[0.75rem] font-semibold text-success">
                    <Sparkles className="h-3.5 w-3.5 shrink-0" />
                    Structured by Tier 2 Cloud Vision
                  </span>
                ) : null}
              </div>
            ) : null}

            {hasCloudKey && lastImageFiles.length > 0 && !manualMode ? (
              <div className="mb-4">
                <Button size="sm" variant="outline" className="w-full" onClick={() => void handleVisionReread()} disabled={visionBusy}>
                  {visionBusy ? <RefreshCw className="h-4 w-4 animate-cw-spin" /> : <Cloud className="h-4 w-4" />}
                  {visionBusy
                    ? 'Extracting handwriting & fields with Cloud Vision...'
                    : visionUsed
                      ? 'Re-run Tier 2 Vision (BYOK)'
                      : 'Smart Read handwriting with Tier 2 Vision (BYOK)'}
                </Button>
              </div>
            ) : null}

            {flags.length > 0 ? (
              <details className="mb-4 rounded-[20px] border border-border bg-card px-4 py-3" open={flags.length <= 2}>
                <summary className="flex cursor-pointer list-none items-center gap-2 text-[0.84375rem] font-semibold text-fg">
                  <Flag className="h-4 w-4 shrink-0 text-warn" />
                  <span className="flex-1">{t('flags_found', { n: flags.length })}</span>
                </summary>
                <div className="mt-3 space-y-2.5">
                  {flags.map((flag, index) => (
                    <RedFlagCard key={`${flag.ruleId}-${index}`} flag={flag} />
                  ))}
                </div>
              </details>
            ) : null}

            <ItemForm
              key={formKey}
              initial={draft}
              onSubmit={handleSaveItem}
              submitLabel={t('save_item')}
              submitting={saving}
              onCancel={onClose}
            />
          </div>
        </div>
      ) : null}

      {step === 'review-statement' && statementDoc ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {header}
          <div className="screen-scroll px-5 pb-28">
            <p className="text-pretty text-[0.8125rem] leading-relaxed text-muted">
              {transactions.length > 0
                ? t('statement_sub', { n: transactions.length, name: statementDoc.name })
                : t('statement_none')}
            </p>
            {transactions.length > 0 ? (
              <div className="mt-4 space-y-2">
                {transactions.slice(0, 80).map((tx) => (
                  <div key={tx.id} className="flex items-center justify-between gap-3 rounded-[18px] border border-border bg-card px-3.5 py-2.5">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[0.875rem] font-semibold text-fg">{tx.merchant}</span>
                      <span className="mt-0.5 block text-[0.75rem] text-muted">
                        {formatDate(tx.date, language)}  ·  {tx.type === 'credit' ? t('tx_credit') : t('tx_debit')}
                      </span>
                    </span>
                    <span className={`tabular shrink-0 text-[0.875rem] font-bold ${tx.type === 'credit' ? 'text-success' : 'text-fg'}`}>
                      {tx.type === 'credit' ? '+' : '−'}
                      {formatINR(tx.amount)}
                    </span>
                  </div>
                ))}
                {transactions.length > 80 ? <p className="text-center text-[0.75rem] text-muted">+{transactions.length - 80}</p> : null}
              </div>
            ) : (
              <Card className="mt-4 px-4 py-4">
                <p className="text-[0.8125rem] leading-relaxed text-fg-soft">{t('statement_none')}</p>
              </Card>
            )}
          </div>
          <div className="absolute inset-x-0 bottom-0 border-t border-border bg-bg px-5 py-3" style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}>
            {transactions.length > 0 ? (
              <Button size="lg" className="w-full" onClick={() => void handleImport()} disabled={importing}>
                {importing ? <RefreshCw className="h-4 w-4 animate-cw-spin" /> : null}
                {t('statement_import', { n: transactions.length })}
              </Button>
            ) : (
              <Button size="lg" variant="outline" className="w-full" onClick={onClose}>
                {t('done')}
              </Button>
            )}
          </div>
        </div>
      ) : null}

      {step === 'done' ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <motion.div
            initial={{ scale: 0.6, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={pop}
            className="flex h-20 w-20 items-center justify-center rounded-full bg-success-soft text-success"
          >
            <Check className="h-9 w-9" strokeWidth={2.6} />
          </motion.div>
          <h2 className="mt-5 text-balance text-[1.25rem] font-extrabold leading-snug tracking-tight text-fg">{doneTitle || t('saved_ok')}</h2>
          {doneDetail ? <p className="mt-2 text-pretty text-sm leading-relaxed text-muted">{doneDetail}</p> : null}
          <div className="mt-6 flex w-full max-w-[280px] flex-col gap-2">
            <Button size="lg" onClick={onClose}>
              {t('done')}
            </Button>
            <Button size="lg" variant="outline" onClick={resetFlow}>
              {t('add_another')}
            </Button>
          </div>
        </div>
      ) : null}

      {cameraLayer}
    </OverlayScreen>
  )
}

function PickOption({ icon, title, subtitle, onClick }: { icon: React.ReactNode; title: string; subtitle: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3.5 rounded-[22px] border border-border bg-card px-4 py-3.5 text-left transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      style={{ boxShadow: 'var(--shadow-card)' }}
    >
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent-text">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[0.9375rem] font-bold leading-snug text-fg">{title}</span>
        <span className="mt-0.5 block text-[0.78125rem] leading-snug text-muted">{subtitle}</span>
      </span>
    </button>
  )
}

export function AddSheet({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (mode: AddMode) => void }) {
  const { t } = useApp()
  return (
    <Sheet open={open} onClose={onClose} title={t('add_title')}>
      <div className="space-y-2.5 pb-1">
        <PickOption icon={<ScanLine className="h-5 w-5" />} title={t('add_scan')} subtitle={t('add_scan_sub')} onClick={() => onPick('scan')} />
        <PickOption icon={<ImageIcon className="h-5 w-5" />} title={t('add_photo')} subtitle={t('add_photo_sub')} onClick={() => onPick('photo')} />
        <PickOption icon={<FileSpreadsheet className="h-5 w-5" />} title={t('add_file')} subtitle={t('add_file_sub')} onClick={() => onPick('file')} />
        <PickOption icon={<PenLine className="h-5 w-5" />} title={t('add_manual')} subtitle={t('add_manual_sub')} onClick={() => onPick('manual')} />
      </div>
    </Sheet>
  )
}
