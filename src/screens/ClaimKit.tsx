import { useEffect, useMemo, useState } from 'react'
import { Copy, Download, FileText, Phone, RotateCcw, Share2, ShieldCheck, Sparkles } from 'lucide-react'
import type { PDFDocumentProxy } from '@/lib/pdf'
import { loadPdfFromBytes, renderPdfPageToCanvas } from '@/lib/pdf'
import { daysUntil, formatDate, formatINR } from '@/lib/format'
import { saveFile, shareText } from '@/lib/capacitorBridge'
import { draftTailoredClaim } from '@/lib/offlineAssistant'
import { useApp } from '@/state/AppContext'
import { Button, Card, inputCls, OverlayScreen, SubHeader } from '@/components/ui'
import { CategoryIcon, DeadlinePill } from '@/components/ItemCard'

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // fall through
  }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    return ok
  } catch {
    return false
  }
}

function DocPreview({ docId, onOpen }: { docId: string; onOpen: () => void }) {
  const { data, getDocumentBytes, t } = useApp()
  const doc = data.docs.find((d) => d.id === docId)
  const [url, setUrl] = useState<string | null>(null)
  const [preview, setPreview] = useState<string | null>(null)

  useEffect(() => {
    if (!doc) return
    let cancelled = false
    let objectUrl: string | null = null
    let pdfDoc: PDFDocumentProxy | null = null
    ;(async () => {
      try {
        const bytes = await getDocumentBytes(docId)
        if (cancelled) return
        if (doc.kind === 'image') {
          objectUrl = URL.createObjectURL(new Blob([bytes], { type: doc.mime || 'image/jpeg' }))
          setUrl(objectUrl)
        } else if (doc.kind === 'pdf') {
          try {
            pdfDoc = await loadPdfFromBytes(bytes)
            const canvas = await renderPdfPageToCanvas(pdfDoc, 1, 760)
            if (!cancelled) setPreview(canvas.toDataURL('image/jpeg', 0.82))
          } catch {
            // preview not available
          }
        }
      } catch (err) {
        console.warn('[v0] Preview failed', err)
      }
    })()
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      pdfDoc?.cleanup().catch(() => undefined)
    }
  }, [docId, doc, getDocumentBytes])

  if (!doc) return null
  const src = url ?? preview
  return (
    <button
      type="button"
      onClick={onOpen}
      className="block w-full overflow-hidden rounded-[20px] border border-border bg-card text-left transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      style={{ boxShadow: 'var(--shadow-card)' }}
    >
      <span className="flex min-h-[128px] w-full items-center justify-center bg-bg">
        {src ? (
          <img src={src} alt={doc.name} className="max-h-64 w-full object-contain" />
        ) : (
          <span className="flex flex-col items-center gap-1.5 py-6 text-muted">
            <FileText className="h-8 w-8" />
            <span className="text-[0.75rem]">{doc.name}</span>
          </span>
        )}
      </span>
      <span className="flex items-center justify-between gap-2 px-3.5 py-2.5">
        <span className="min-w-0 truncate text-[0.8125rem] font-semibold text-fg">{doc.name}</span>
        <span className="shrink-0 text-[0.75rem] font-semibold text-accent-text">{t('view_doc')}</span>
      </span>
    </button>
  )
}

export function ClaimKit({ itemId, onClose, onOpenDoc }: { itemId: string; onClose: () => void; onOpenDoc: (docId: string) => void }) {
  const { data, activeProfile, t, language, toast } = useApp()
  const item = data.items.find((i) => i.id === itemId)

  const [issueInput, setIssueInput] = useState('')
  const [tailoredMessage, setTailoredMessage] = useState('')

  const linkedDocs = useMemo(() => {
    if (!item) return []
    return data.docs.filter((d) => d.linkedItemId === item.id || item.documentIds.includes(d.id))
  }, [data.docs, item])

  const defaultMessage = useMemo(() => {
    if (!item) return ''
    const brand = item.brand || item.store || t('support_contact')
    const key = item.serial ? 'claim_template_full' : 'claim_template_short'
    return t(key, {
      brand,
      title: item.title,
      serial: item.serial ?? '',
      purchaseDate: item.purchaseDate ? formatDate(item.purchaseDate, language, 'long') : '-',
      amount: typeof item.amount === 'number' ? formatINR(item.amount) : '-',
      expiryDate: item.expiryDate ? formatDate(item.expiryDate, language, 'long') : t('no_expiry'),
      name: activeProfile?.name ?? '',
    })
  }, [item, t, language, activeProfile])

  if (!item) {
    return (
      <OverlayScreen>
        <SubHeader title={t('claim_title')} onBack={onClose} />
        <div className="flex flex-1 items-center justify-center px-8">
          <p className="text-[0.9375rem] font-semibold text-fg">{t('nothing_here')}</p>
        </div>
      </OverlayScreen>
    )
  }

  const activeMessage = tailoredMessage || defaultMessage
  const days = daysUntil(item.expiryDate)

  const daysValue = (() => {
    if (!item.expiryDate || days === null) return t('no_expiry')
    if (days < 0) return t('claim_expired', { n: Math.abs(days) })
    if (days === 0) return t('due_today')
    if (days === 1) return t('day_left')
    return t('days_left', { n: days })
  })()

  const handleTailorClaim = () => {
    const drafted = draftTailoredClaim({
      item,
      issueDescription: issueInput,
      userName: activeProfile?.name ?? '',
      purchaseDateFormatted: item.purchaseDate ? formatDate(item.purchaseDate, language, 'long') : '-',
      expiryDateFormatted: item.expiryDate ? formatDate(item.expiryDate, language, 'long') : t('no_expiry'),
      amountFormatted: typeof item.amount === 'number' ? formatINR(item.amount) : '-',
    })
    setTailoredMessage(drafted)
  }

  const buildPacket = () => {
    const rows = [
      t('claim_packet_title'),
      '',
      `${t('claim_product')}: ${item.title}`,
      item.brand ? `${t('f_brand')}: ${item.brand}` : '',
      item.serial ? `${t('claim_serial')}: ${item.serial}` : '',
      item.purchaseDate ? `${t('claim_purchased')}: ${formatDate(item.purchaseDate, language, 'long')}` : '',
      typeof item.amount === 'number' ? `${t('claim_invoice')}: ${formatINR(item.amount)}` : '',
      item.expiryDate ? `${t('f_expiry')}: ${formatDate(item.expiryDate, language, 'long')}` : '',
      `${t('claim_days_left')}: ${daysValue}`,
      '',
      '---',
      '',
      activeMessage,
      '',
      '---',
      `${t('claim_helpline')}: 1915, consumerhelpline.gov.in`,
      t('claim_footer'),
    ].filter((line) => line !== undefined)
    return rows.filter((line, index) => !(line === '' && rows[index - 1] === '')).join('\n')
  }

  const handleCopy = async () => {
    const ok = await copyText(activeMessage)
    toast(ok ? t('claim_copied') : t('process_failed'), ok ? 'default' : 'error')
  }

  const handleShare = async () => {
    const packet = buildPacket()
    const shared = await shareText(t('claim_packet_title'), packet)
    if (!shared) {
      const safe = item.title.replace(/[^\w\d-]+/g, '-').slice(0, 32) || 'warranty'
      await saveFile(`${safe}-claim-kit.txt`, new Blob([packet], { type: 'text/plain' }))
      toast(t('claim_downloaded'))
    }
  }

  const handleDownload = async () => {
    const safe = item.title.replace(/[^\w\d-]+/g, '-').slice(0, 32) || 'warranty'
    await saveFile(`${safe}-claim-kit.txt`, new Blob([buildPacket()], { type: 'text/plain' }))
    toast(t('claim_downloaded'))
  }

  return (
    <OverlayScreen>
      <SubHeader title={t('claim_title')} onBack={onClose} />
      <div className="screen-scroll px-5 pb-28">
        <p className="text-pretty text-[0.8125rem] leading-relaxed text-muted">{t('claim_sub')}</p>

        <Card className="mt-3 p-4">
          <div className="flex items-start gap-3">
            <CategoryIcon category="warranty" size="lg" />
            <div className="min-w-0 flex-1">
              <h1 className="text-balance text-[1.125rem] font-extrabold leading-tight tracking-tight text-fg">{item.title}</h1>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <DeadlinePill item={item} t={t} />
                {item.brand ? <span className="text-[0.78125rem] text-muted">{item.brand}</span> : null}
              </div>
            </div>
          </div>
          <div className="mt-3 space-y-2 border-t border-border pt-3 text-[0.84375rem]">
            {item.serial ? (
              <div className="flex justify-between gap-3">
                <span className="text-muted">{t('claim_serial')}</span>
                <span className="break-all text-right font-semibold text-fg">{item.serial}</span>
              </div>
            ) : null}
            {item.purchaseDate ? (
              <div className="flex justify-between gap-3">
                <span className="text-muted">{t('claim_purchased')}</span>
                <span className="text-right font-semibold text-fg">{formatDate(item.purchaseDate, language, 'long')}</span>
              </div>
            ) : null}
            {typeof item.amount === 'number' ? (
              <div className="flex justify-between gap-3">
                <span className="text-muted">{t('claim_invoice')}</span>
                <span className="tabular text-right font-semibold text-fg">{formatINR(item.amount)}</span>
              </div>
            ) : null}
            <div className="flex justify-between gap-3">
              <span className="text-muted">{t('claim_days_left')}</span>
              <span className={`text-right font-semibold ${days !== null && days < 0 ? 'text-danger' : 'text-fg'}`}>{daysValue}</span>
            </div>
          </div>
        </Card>

        <section className="mt-5">
          <h2 className="px-1 text-[0.8125rem] font-bold uppercase tracking-[0.08em] text-muted">{t('claim_attached')}</h2>
          <div className="mt-2 space-y-2.5">
            {linkedDocs.length === 0 ? (
              <Card className="flex items-start gap-3 px-4 py-3.5">
                <FileText className="mt-0.5 h-5 w-5 shrink-0 text-muted" />
                <p className="text-pretty text-[0.8125rem] leading-relaxed text-muted">{t('claim_no_doc')}</p>
              </Card>
            ) : (
              linkedDocs.map((doc) => <DocPreview key={doc.id} docId={doc.id} onOpen={() => onOpenDoc(doc.id)} />)
            )}
          </div>
        </section>

        <section className="mt-5">
          <h2 className="px-1 text-[0.8125rem] font-bold uppercase tracking-[0.08em] text-muted">{t('claim_message')}</h2>
          <Card className="mt-2 p-4">
            <div className="mb-3 space-y-2 border-b border-border pb-3">
              <input
                className={inputCls}
                value={issueInput}
                onChange={(e) => setIssueInput(e.target.value)}
                placeholder="Describe what went wrong (optional)"
              />
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="soft" className="flex-1" onClick={handleTailorClaim}>
                  <Sparkles className="h-4 w-4" />
                  Tailor claim letter
                </Button>
                {tailoredMessage ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setTailoredMessage('')
                      setIssueInput('')
                    }}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset
                  </Button>
                ) : null}
              </div>
            </div>

            <p className="whitespace-pre-wrap text-pretty text-[0.8125rem] leading-relaxed text-fg-soft">{activeMessage}</p>
            <Button variant="soft" className="mt-3 w-full" onClick={() => void handleCopy()}>
              <Copy className="h-4 w-4" />
              {t('claim_copy')}
            </Button>
          </Card>
        </section>

        {item.supportPhone || item.supportEmail ? (
          <Card className="mt-4 p-4">
            <h2 className="text-[0.8125rem] font-bold uppercase tracking-[0.08em] text-muted">{t('claim_contact')}</h2>
            <div className="mt-2 flex flex-wrap gap-2">
              {item.supportPhone ? (
                <a
                  href={`tel:${item.supportPhone.replace(/\s/g, '')}`}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-bg px-3.5 text-[0.8125rem] font-semibold text-fg"
                >
                  <Phone className="h-4 w-4 text-accent-text" />
                  {item.supportPhone}
                </a>
              ) : null}
              {item.supportEmail ? (
                <a
                  href={`mailto:${item.supportEmail}`}
                  className="inline-flex min-h-10 max-w-full items-center gap-1.5 rounded-full border border-border bg-bg px-3.5 text-[0.8125rem] font-semibold text-fg"
                >
                  <span className="truncate">{item.supportEmail}</span>
                </a>
              ) : null}
            </div>
          </Card>
        ) : null}

        <Card className="mt-4 flex items-start gap-3 p-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent-text">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[0.875rem] font-bold text-fg">{t('claim_helpline')}</p>
            <p className="mt-1 text-[0.8125rem] leading-relaxed text-muted">{t('claim_helpline_desc')}</p>
            <a href="tel:1915" className="mt-2 inline-flex items-center gap-1.5 text-[0.8125rem] font-semibold text-accent-text">
              <Phone className="h-3.5 w-3.5" />
              1915
            </a>
          </div>
        </Card>
      </div>

      <div className="absolute inset-x-0 bottom-0 flex gap-2 border-t border-border bg-bg px-5 py-3" style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}>
        <Button variant="outline" className="flex-1" onClick={() => void handleDownload()}>
          <Download className="h-4 w-4" />
          {t('claim_export')}
        </Button>
        <Button className="flex-1" onClick={() => void handleShare()}>
          <Share2 className="h-4 w-4" />
          {t('claim_share')}
        </Button>
      </div>
    </OverlayScreen>
  )
}
