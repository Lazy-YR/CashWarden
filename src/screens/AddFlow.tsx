import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Camera,
  Check,
  ChevronLeft,
  FileSpreadsheet,
  FileText,
  Flag,
  Image as ImageIcon,
  PenLine,
  RefreshCw,
  ScanLine,
  X,
} from 'lucide-react'
import type { DocKind, DocMeta, RedFlag, Transaction } from '@/types'
import { formatDate, formatINR } from '@/lib/format'
import { parseReceipt, parseTransactionsFromRows, parseTransactionsFromText, looksLikeStatement } from '@/lib/parsers'
import { detectRedFlags } from '@/lib/redFlags'
import { recognizeCanvas, recognizeImage } from '@/lib/ocr'
import { extractPdfText, loadPdfFromBytes, renderPdfPageToCanvas } from '@/lib/pdf'
import { readSheet, rowsToText } from '@/lib/sheets'
import { useApp } from '@/state/AppContext'
import { Button, Card, OverlayScreen, ProgressBar, Sheet, SubHeader, Wordmark, useMotionPreset } from '@/components/ui'
import { ItemForm, type ItemFormValue } from '@/components/ItemForm'
import { RedFlagCard } from '@/components/ItemCard'

export type AddMode = 'scan' | 'photo' | 'file' | 'manual'

type Step = 'pick' | 'processing' | 'review-item' | 'review-statement' | 'done' | 'error'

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

function draftFromParsed(parsed: ReturnType<typeof parseReceipt>, docId?: string, fileName?: string): ItemFormValue {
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
    redFlags: parsed.redFlags,
    ocrText: parsed.ocrText,
    documentIds: docId ? [docId] : [],
  }
}

export function AddFlow({
  initial,
  onClose,
}: {
  initial: { mode?: AddMode; sharedText?: string }
  onClose: () => void
}) {
  const { t, language, addDocument, updateDocument, saveItem, importTransactions, toast } = useApp()
  const { pop } = useMotionPreset()

  const [step, setStep] = useState<Step>(initial.sharedText || initial.mode === 'manual' ? 'review-item' : 'pick')
  const [manualMode, setManualMode] = useState(initial.mode === 'manual' && !initial.sharedText)
  const [draft, setDraft] = useState<ItemFormValue>(() => {
    if (initial.sharedText) {
      const parsed = parseReceipt(initial.sharedText, '')
      return { ...draftFromParsed(parsed), title: parsed.title === 'Scanned bill' ? '' : parsed.title }
    }
    return emptyDraft()
  })
  const [documents, setDocuments] = useState<DocMeta[]>([])
  const [statementDoc, setStatementDoc] = useState<DocMeta | null>(null)
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [progress, setProgress] = useState<{ label: string; value: number }>({ label: 'processing', value: 0 })
  const [errorText, setErrorText] = useState('')
  const [saving, setSaving] = useState(false)
  const [importing, setImporting] = useState(false)
  const [doneTitle, setDoneTitle] = useState('')
  const [doneDetail, setDoneDetail] = useState('')

  const [cameraOpen, setCameraOpen] = useState(initial.mode === 'scan')
  const [cameraError, setCameraError] = useState(false)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const photoInputRef = useRef<HTMLInputElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const cameraInputRef = useRef<HTMLInputElement | null>(null)
  const autoTriggered = useRef(false)

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
  }, [])

  // Start the live camera for "Scan paper bill"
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
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }
        streamRef.current = stream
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

  // Auto-open gallery or file picker for photo/file modes
  useEffect(() => {
    if (autoTriggered.current) return
    autoTriggered.current = true
    if (initial.mode === 'photo') {
      const timer = setTimeout(() => photoInputRef.current?.click(), 120)
      return () => clearTimeout(timer)
    }
    if (initial.mode === 'file') {
      const timer = setTimeout(() => fileInputRef.current?.click(), 120)
      return () => clearTimeout(timer)
    }
  }, [initial.mode])

  useEffect(() => () => stopStream(), [stopStream])

  const setProgressState = (label: string, value: number) => setProgress({ label, value })

  const processFile = useCallback(
    async (file: File) => {
      setCameraOpen(false)
      setStep('processing')
      setErrorText('')
      setProgress({ label: 'processing', value: 0.04 })
      try {
        const kind = DOC_KIND_BY_NAME(file.name, file.type || '')
        if (kind === 'other') {
          setErrorText(t('process_failed'))
          setStep('error')
          return
        }

        if (kind === 'image') {
          setProgressState('ocr_prepare', 0.08)
          const { text } = await recognizeImage(file, (p) => setProgress({ label: p.label, value: 0.1 + p.progress * 0.75 }))
          setProgressState('tx_parse', 0.9)
          const flags = detectRedFlags(text)
          const name = file.name && file.name !== 'image' ? file.name : `Scan ${new Date().toLocaleDateString('en-IN')}.jpg`
          const doc = await addDocument({ file, name, mime: file.type || 'image/jpeg', kind: 'image', text, redFlags: flags, source: 'scan' })
          setDocuments((prev) => [doc, ...prev])
          const txs = parseTransactionsFromText(text, { id: doc.id, name: doc.name })
          if (looksLikeStatement(text, txs.length, 'image') && txs.length > 0) {
            setStatementDoc(doc)
            setTransactions(txs)
            setManualMode(false)
            setStep('review-statement')
          } else {
            const parsed = parseReceipt(text, '')
            setDraft(draftFromParsed(parsed, doc.id, doc.name))
            setManualMode(false)
            setStep('review-item')
          }
          return
        }

        if (kind === 'pdf') {
          setProgressState('pdf_reading', 0.25)
          const bytes = await file.arrayBuffer()
          let { text, pages } = await extractPdfText(bytes)
          if (text.replace(/\s/g, '').length < 24) {
            // Scanned PDF: read page one with OCR
            setProgressState('ocr_prepare', 0.35)
            let pdfDoc: Awaited<ReturnType<typeof loadPdfFromBytes>> | null = null
            try {
              pdfDoc = await loadPdfFromBytes(bytes)
              const canvas = await renderPdfPageToCanvas(pdfDoc, 1, 1600)
              const ocr = await recognizeCanvas(canvas, (p) => setProgress({ label: p.label, value: 0.4 + p.progress * 0.45 }))
              if (ocr.text.trim().length > text.trim().length) text = ocr.text
            } catch (err) {
              console.warn('[v0] Scanned PDF OCR failed', err)
            } finally {
              pdfDoc?.cleanup().catch(() => undefined)
            }
          }
          setProgressState('tx_parse', 0.92)
          const flags = detectRedFlags(text)
          const doc = await addDocument({ file, name: file.name || 'Document.pdf', mime: 'application/pdf', kind: 'pdf', text, redFlags: flags, pages, source: 'pdf' })
          setDocuments((prev) => [doc, ...prev])
          const txs = parseTransactionsFromText(text, { id: doc.id, name: doc.name })
          if (looksLikeStatement(text, txs.length, 'pdf') && txs.length > 0) {
            setStatementDoc(doc)
            setTransactions(txs)
            setManualMode(false)
            setStep('review-statement')
          } else {
            const parsed = parseReceipt(text, doc.name.replace(/\.[^.]+$/, ''))
            setDraft(draftFromParsed(parsed, doc.id, doc.name))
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
        setDocuments((prev) => [doc, ...prev])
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
    [addDocument, t],
  )

  const handleFileInput = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) void processFile(file)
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
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.92))
    if (!blob) return
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
    const file = new File([blob], `Bill ${stamp}.jpg`, { type: 'image/jpeg' })
    stopStream()
    void processFile(file)
  }

  const resetFlow = () => {
    setDraft(emptyDraft())
    setDocuments([])
    setStatementDoc(null)
    setTransactions([])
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
      // Flags now live on the item, so drop the copy on the linked file to avoid showing them twice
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
    step === 'pick' ? null : step === 'processing' ? null : step === 'done' ? null : (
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
            setCameraOpen(true)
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
            setDocuments([])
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
            <span className="h-11 w-11" />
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

      {step === 'processing' ? (
        <div className="flex flex-1 flex-col items-center justify-center px-8 text-center" role="status" aria-live="polite">
          <div className="flex h-16 w-16 items-center justify-center rounded-[22px] bg-accent-soft text-accent-text">
            <RefreshCw className="h-7 w-7 animate-cw-spin" />
          </div>
          <h2 className="mt-5 text-[1.125rem] font-bold tracking-tight text-fg">{t('processing')}</h2>
          <p className="mt-1.5 text-[0.8125rem] text-muted">{t(progress.label)}</p>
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

            {documents.length > 0 ? (
              <div className="mb-4 flex flex-wrap gap-2">
                {documents.map((doc) => (
                  <span key={doc.id} className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-accent-soft px-3 py-1.5 text-[0.75rem] font-semibold text-accent-text">
                    <FileText className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{doc.name}</span>
                  </span>
                ))}
              </div>
            ) : null}

            {flags.length > 0 ? (
              <details className="mb-4 rounded-[20px] border border-border bg-card px-4 py-3" open={flags.length <= 1}>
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
