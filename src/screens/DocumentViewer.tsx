import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  RefreshCw,
  RotateCw,
  Search,
  Sun,
  Trash2,
  Type,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import type { Transaction } from '@/types'
import { formatBytes, formatDate } from '@/lib/format'
import { extractPdfPages, loadPdfFromBytes, renderPdfPage, type PDFDocumentProxy } from '@/lib/pdf'
import { formatCell, readSheet } from '@/lib/sheets'
import { parseTransactionsFromRows, parseTransactionsFromText } from '@/lib/parsers'
import { useApp } from '@/state/AppContext'
import { Button, IconButton, OverlayScreen, Sheet, SubHeader, inputCls } from '@/components/ui'

const MAX_ROWS = 250

function PageText({ text, query }: { text: string; query: string }) {
  if (!query) {
    return <p className="select-text whitespace-pre-wrap break-words font-sans text-[0.8125rem] leading-relaxed text-fg-soft">{text}</p>
  }
  const lower = text.toLowerCase()
  const q = query.toLowerCase()
  const parts: ReactNode[] = []
  let start = 0
  let index = lower.indexOf(q, start)
  let key = 0
  while (index !== -1 && key < 80) {
    if (index > start) parts.push(text.slice(start, index))
    parts.push(
      <mark key={key} className="rounded bg-warn-soft px-0.5 font-semibold text-fg">
        {text.slice(index, index + query.length)}
      </mark>,
    )
    start = index + query.length
    index = lower.indexOf(q, start)
    key++
  }
  if (start < text.length) parts.push(text.slice(start))
  return <p className="select-text whitespace-pre-wrap break-words font-sans text-[0.8125rem] leading-relaxed text-fg-soft">{parts}</p>
}

export function DocumentViewer({ docId, onClose }: { docId: string; onClose: () => void }) {
  const { t, language, data, getDocumentBytes, deleteDocument, importTransactions, toast } = useApp()
  const doc = data.docs.find((d) => d.id === docId)

  const [bytes, setBytes] = useState<ArrayBuffer | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [imageUrl, setImageUrl] = useState<string | null>(null)
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null)
  const [zoom, setZoom] = useState(1)
  const [rotation, setRotation] = useState(0)
  const [bright, setBright] = useState(false)
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  const [page, setPage] = useState(1)
  const [pageTexts, setPageTexts] = useState<string[]>([])
  const [query, setQuery] = useState('')
  const [sheet, setSheet] = useState<{ rows: unknown[][]; sheetName: string } | null>(null)
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null)
  const [importing, setImporting] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [showText, setShowText] = useState(false)
  const [frameW, setFrameW] = useState(0)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const pinchRef = useRef<{ dist: number; zoom: number } | null>(null)
  const lastTapRef = useRef(0)

  const touchDistance = (touches: React.TouchList) => {
    const a = touches[0]
    const b = touches[1]
    if (!a || !b) return 0
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
  }

  const handleImageTouchStart = (event: React.TouchEvent) => {
    if (event.touches.length === 2) {
      pinchRef.current = { dist: touchDistance(event.touches), zoom }
    }
  }

  const handleImageTouchMove = (event: React.TouchEvent) => {
    const start = pinchRef.current
    if (event.touches.length !== 2 || !start || start.dist <= 0) return
    const ratio = touchDistance(event.touches) / start.dist
    const next = Math.min(4, Math.max(0.5, start.zoom * ratio))
    setZoom(Math.round(next * 100) / 100)
  }

  const handleImageTouchEnd = (event: React.TouchEvent) => {
    if (event.touches.length < 2) pinchRef.current = null
    if (event.changedTouches.length === 1 && event.touches.length === 0) {
      const now = Date.now()
      if (now - lastTapRef.current < 300) {
        setZoom((value) => (value > 1.2 ? 1 : 2))
        lastTapRef.current = 0
      } else {
        lastTapRef.current = now
      }
    }
  }

  // Keep the image zoom relative to the visible viewer width. The scroll container
  // only mounts after the encrypted bytes finish loading, so re-measure then.
  useEffect(() => {
    if (doc?.kind !== 'image' || !bytes) return
    const el = scrollRef.current
    if (!el) return
    const update = () => setFrameW(el.clientWidth)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [doc?.kind, docId, bytes])

  // Load encrypted bytes
  useEffect(() => {
    let cancelled = false
    setBytes(null)
    setLoadError(false)
    getDocumentBytes(docId)
      .then((buffer) => {
        if (!cancelled) setBytes(buffer)
      })
      .catch((err) => {
        console.warn('[v0] Could not load document bytes', err)
        if (!cancelled) setLoadError(true)
      })
    return () => {
      cancelled = true
    }
  }, [docId, getDocumentBytes])

  // Images
  useEffect(() => {
    if (!bytes || doc?.kind !== 'image') return
    const blob = new Blob([bytes], { type: doc.mime || 'image/png' })
    const url = URL.createObjectURL(blob)
    setImageUrl(url)
    setNatural(null)
    return () => {
      URL.revokeObjectURL(url)
    }
  }, [bytes, doc?.kind, doc?.mime])

  // PDFs
  useEffect(() => {
    if (!bytes || doc?.kind !== 'pdf') return
    let cancelled = false
    let activePdf: PDFDocumentProxy | null = null
    ;(async () => {
      try {
        const loaded = await loadPdfFromBytes(bytes)
        if (cancelled) {
          loaded.cleanup().catch(() => undefined)
          return
        }
        activePdf = loaded
        setPdf(loaded)
        setPage(1)
        try {
          const pages = await extractPdfPages(bytes)
          if (!cancelled) setPageTexts(pages)
        } catch {
          if (!cancelled) setPageTexts([])
        }
      } catch (err) {
        console.warn('[v0] Could not open PDF', err)
        if (!cancelled) setLoadError(true)
      }
    })()
    return () => {
      cancelled = true
      activePdf?.cleanup().catch(() => undefined)
      setPdf(null)
    }
  }, [bytes, doc?.kind])

  // Render the active PDF page
  useEffect(() => {
    if (!pdf) return
    const canvas = canvasRef.current
    if (!canvas) return
    let cancelled = false
    ;(async () => {
      try {
        const currentPage = await pdf.getPage(page)
        const base = currentPage.getViewport({ scale: 1 })
        const container = scrollRef.current
        const available = Math.max(240, (container?.clientWidth ?? 390) - 24)
        const fit = Math.max(0.35, Math.min(2.6, available / base.width))
        const { width, height } = await renderPdfPage(pdf, page, canvas, fit * zoom)
        if (!cancelled) setDims({ w: width, h: height })
      } catch (err) {
        console.warn('[v0] PDF page render failed', err)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [pdf, page, zoom])

  // Sheets
  useEffect(() => {
    if (!bytes || doc?.kind !== 'sheet') return
    try {
      const parsed = readSheet(bytes, { name: doc?.name, mime: doc?.mime })
      setSheet({ rows: parsed.rows, sheetName: parsed.sheetName })
    } catch (err) {
      console.warn('[v0] Could not read sheet', err)
      setLoadError(true)
    }
  }, [bytes, doc?.kind])

  const candidateTxs = useMemo<Transaction[]>(() => {
    if (!doc) return []
    if (doc.kind === 'sheet' && sheet) return parseTransactionsFromRows(sheet.rows, { id: doc.id, name: doc.name })
    if ((doc.kind === 'pdf' || doc.kind === 'image') && doc.text) return parseTransactionsFromText(doc.text, { id: doc.id, name: doc.name })
    return []
  }, [doc, sheet])

  const runImport = useCallback(async () => {
    if (!doc || !candidateTxs.length) return
    setImporting(true)
    try {
      const result = await importTransactions(candidateTxs)
      if (result.added === 0) {
        toast(t('statement_already'))
      } else {
        toast(t('statement_imported', { n: result.added }))
        if (result.alerts.length) setTimeout(() => toast(t('alerts_found', { n: result.alerts.length })), 900)
      }
    } catch (err) {
      console.error('[v0] Import from viewer failed', err)
      toast(t('process_failed'), 'error')
    } finally {
      setImporting(false)
    }
  }, [doc, candidateTxs, importTransactions, toast, t])

  const handleDelete = async () => {
    if (!doc) return
    setDeleting(true)
    try {
      await deleteDocument(doc.id)
      toast(t('doc_deleted'))
      onClose()
    } catch (err) {
      console.error('[v0] Delete document failed', err)
      toast(t('process_failed'), 'error')
      setDeleting(false)
    }
  }

  const q = query.trim().toLowerCase()
  const matchingPages = useMemo(() => {
    if (!q) return []
    return pageTexts.map((text, index) => (text.toLowerCase().includes(q) ? index + 1 : 0)).filter((n) => n > 0)
  }, [q, pageTexts])

  const loading = !loadError && (!doc || !bytes)
  const headerTitle = doc?.name ?? t('vault_title')

  return (
    <OverlayScreen>
      <SubHeader
        title={headerTitle}
        onBack={onClose}
        action={
          doc ? (
            <IconButton label={t('delete')} onClick={() => setConfirmDelete(true)}>
              <Trash2 className="h-[19px] w-[19px]" />
            </IconButton>
          ) : null
        }
      />
      {doc ? (
        <p className="px-5 pb-2 text-[0.75rem] text-muted">
          {formatDate(doc.createdAt.slice(0, 10), language)}  ·  {formatBytes(doc.size)}
        </p>
      ) : null}

      {loading ? (
        <div className="flex flex-1 items-center justify-center">
          <p className="flex items-center gap-2 text-sm text-muted">
            <RefreshCw className="h-4 w-4 animate-cw-spin" />
            {t('viewer_loading')}
          </p>
        </div>
      ) : null}

      {loadError || !doc ? (
        <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
          <FileText className="h-10 w-10 text-muted" />
          <p className="mt-3 text-[0.9375rem] font-semibold text-fg">{t('viewer_failed')}</p>
        </div>
      ) : null}

      {doc && !loading && !loadError && doc.kind === 'image' ? (
        <>
          <div className="flex items-center gap-1 px-3 pb-1">
            <IconButton label={t('viewer_zoom_out')} onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.25) * 100) / 100))} className="border border-border bg-card">
              <ZoomOut className="h-5 w-5" />
            </IconButton>
            <IconButton label={t('viewer_zoom_in')} onClick={() => setZoom((z) => Math.min(4, Math.round((z + 0.25) * 100) / 100))} className="border border-border bg-card">
              <ZoomIn className="h-5 w-5" />
            </IconButton>
            <IconButton label={t('viewer_rotate')} onClick={() => setRotation((r) => (r + 90) % 360)} className="border border-border bg-card">
              <RotateCw className="h-5 w-5" />
            </IconButton>
            <IconButton
              label={t('viewer_brightness')}
              onClick={() => setBright((b) => !b)}
              aria-pressed={bright}
              className={bright ? 'border border-accent bg-accent-soft text-accent-text' : 'border border-border bg-card'}
            >
              <Sun className="h-5 w-5" />
            </IconButton>
          </div>
          <div
            ref={scrollRef}
            className="screen-scroll px-3 pb-5"
            style={{ overflow: 'auto', touchAction: 'pan-x pan-y' }}
            onTouchStart={handleImageTouchStart}
            onTouchMove={handleImageTouchMove}
            onTouchEnd={handleImageTouchEnd}
          >
            {imageUrl ? (
              <div className={zoom > 1 ? 'flex w-max items-start' : 'flex min-h-full w-full items-start justify-center'}>
                <img
                  src={imageUrl}
                  alt={doc.name}
                  onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
                  onDoubleClick={() => setZoom((value) => (value > 1.2 ? 1 : 2))}
                  draggable={false}
                  className="shrink-0 rounded-2xl bg-card object-contain"
                  style={{
                    width: frameW ? Math.round(Math.max(120, frameW - 24) * zoom) : undefined,
                    maxWidth: 'none',
                    transform: `rotate(${rotation}deg)`,
                    filter: bright ? 'brightness(1.75) contrast(1.1)' : undefined,
                    transition: 'transform 0.15s ease',
                  }}
                />
              </div>
            ) : null}
          </div>
          {natural ? (
            <p className="px-5 pb-2 text-center text-[0.71875rem] text-muted">
              {natural.w} × {natural.h}  ·  {Math.round(zoom * 100)}%
            </p>
          ) : null}
          {candidateTxs.length > 0 ? (
            <div className="border-t border-border px-5 py-3">
              <Button className="w-full" size="md" onClick={() => void runImport()} disabled={importing}>
                {importing ? <RefreshCw className="h-4 w-4 animate-cw-spin" /> : null}
                {t('viewer_import_guard')}
              </Button>
            </div>
          ) : null}
        </>
      ) : null}

      {doc && !loading && !loadError && doc.kind === 'pdf' ? (
        <>
          <div className="flex items-center gap-1 px-3 pb-1">
            <IconButton label={t('viewer_zoom_out')} onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.25) * 100) / 100))} className="border border-border bg-card">
              <ZoomOut className="h-5 w-5" />
            </IconButton>
            <IconButton label={t('viewer_zoom_in')} onClick={() => setZoom((z) => Math.min(3, Math.round((z + 0.25) * 100) / 100))} className="border border-border bg-card">
              <ZoomIn className="h-5 w-5" />
            </IconButton>
            <IconButton
              label={t('viewer_text_toggle')}
              aria-pressed={showText}
              onClick={() => setShowText((value) => !value)}
              className={showText ? 'border border-accent bg-accent-soft text-accent-text' : 'border border-border bg-card'}
            >
              <Type className="h-5 w-5" />
            </IconButton>
          </div>
          {pageTexts.some((text) => text.trim().length > 0) ? (
            <div className="px-4 pb-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                <input
                  className={`${inputCls} min-h-11 rounded-full py-2.5 pl-10 text-sm`}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t('viewer_search_ph')}
                  aria-label={t('viewer_search_ph')}
                />
              </div>
              {q ? (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {matchingPages.length === 0 ? (
                    <span className="text-[0.78125rem] text-muted">{t('viewer_no_match')}</span>
                  ) : (
                    matchingPages.slice(0, 12).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setPage(p)}
                        className={`rounded-full px-2.5 py-1 text-[0.75rem] font-semibold ${p === page ? 'bg-accent text-accent-ink' : 'bg-accent-soft text-accent-text'}`}
                      >
                        {t('viewer_page', { n: p, total: pdf?.numPages ?? pageTexts.length })}
                      </button>
                    ))
                  )}
                </div>
              ) : null}
            </div>
          ) : null}
          {showText ? (
            <div className="px-4 pb-2">
              <div className="max-h-52 overflow-y-auto rounded-2xl border border-border bg-card px-3.5 py-3">
                <p className="mb-1.5 text-[0.6875rem] font-semibold uppercase tracking-[0.06em] text-muted">{t('viewer_text_hint')}</p>
                {pageTexts[page - 1] && pageTexts[page - 1].trim() ? (
                  <PageText text={pageTexts[page - 1]} query={query.trim()} />
                ) : (
                  <p className="text-[0.8125rem] text-muted">{t('viewer_text_empty')}</p>
                )}
              </div>
            </div>
          ) : null}
          <div ref={scrollRef} className="screen-scroll px-3 pb-4">
            <div className="flex justify-center">
              <canvas
                ref={canvasRef}
                className="rounded-xl bg-card"
                style={{ width: dims?.w, height: dims?.h }}
                aria-label={t('viewer_page', { n: page, total: pdf?.numPages ?? 1 })}
              />
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-3">
            <Button variant="outline" size="sm" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}>
              <ChevronLeft className="h-4 w-4" />
              {t('back')}
            </Button>
            <span className="tabular min-w-0 truncate text-center text-[0.78125rem] font-semibold text-fg-soft">
              {t('viewer_page', { n: page, total: pdf?.numPages ?? 1 })}
            </span>
            <Button variant="outline" size="sm" onClick={() => setPage((p) => Math.min(pdf?.numPages ?? 1, p + 1))} disabled={!pdf || page >= pdf.numPages}>
              {t('next')}
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
          {candidateTxs.length > 0 ? (
            <div className="border-t border-border px-5 py-3">
              <Button className="w-full" size="md" onClick={() => void runImport()} disabled={importing}>
                {importing ? <RefreshCw className="h-4 w-4 animate-cw-spin" /> : null}
                {t('viewer_import_guard')}
              </Button>
            </div>
          ) : null}
        </>
      ) : null}

      {doc && !loading && !loadError && doc.kind === 'sheet' ? (
        <>
          {sheet ? (
            <div className="screen-scroll px-4 pb-4">
              <div className="overflow-x-auto rounded-2xl border border-border bg-card">
                <table className="min-w-full border-collapse text-left text-[0.75rem]">
                  <tbody>
                    {sheet.rows.slice(0, MAX_ROWS).map((row, rowIndex) => (
                      <tr key={rowIndex} className={rowIndex === 0 ? 'bg-accent-soft' : ''}>
                        {(row as unknown[]).map((cell, cellIndex) => {
                          const cellClass = `whitespace-nowrap border-b border-border px-3 py-2 align-top ${rowIndex === 0 ? 'font-bold text-accent-text' : 'text-fg-soft'}`
                          return rowIndex === 0 ? (
                            <th key={cellIndex} className={cellClass}>
                              {formatCell(cell)}
                            </th>
                          ) : (
                            <td key={cellIndex} className={cellClass}>
                              {formatCell(cell)}
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {sheet.rows.length > MAX_ROWS ? (
                <p className="mt-2 text-center text-[0.75rem] text-muted">+{sheet.rows.length - MAX_ROWS}</p>
              ) : null}
            </div>
          ) : (
            <div className="flex flex-1 items-center justify-center">
              <RefreshCw className="h-5 w-5 animate-cw-spin text-muted" />
            </div>
          )}
          {candidateTxs.length === 0 ? (
            <p className="border-t border-border px-5 py-3 text-center text-[0.78125rem] text-muted">{t('doc_no_transactions')}</p>
          ) : (
            <div className="border-t border-border px-5 py-3">
              <Button className="w-full" size="md" onClick={() => void runImport()} disabled={importing}>
                {importing ? <RefreshCw className="h-4 w-4 animate-cw-spin" /> : null}
                {t('viewer_import_guard')}
              </Button>
            </div>
          )}
        </>
      ) : null}

      {doc && doc.kind === 'other' && !loading && !loadError ? (
        <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
          <FileText className="h-10 w-10 text-muted" />
          <p className="mt-3 text-[0.9375rem] font-semibold text-fg">{t('viewer_failed')}</p>
        </div>
      ) : null}

      <Sheet
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={t('doc_delete_title')}
        footer={
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" onClick={() => setConfirmDelete(false)} disabled={deleting}>
              {t('cancel')}
            </Button>
            <Button variant="danger" className="flex-1" onClick={() => void handleDelete()} disabled={deleting}>
              {deleting ? <RefreshCw className="h-4 w-4 animate-cw-spin" /> : null}
              {t('delete')}
            </Button>
          </div>
        }
      >
        <p className="pb-2 text-pretty text-sm leading-relaxed text-fg-soft">{t('doc_delete_body')}</p>
      </Sheet>
    </OverlayScreen>
  )
}
