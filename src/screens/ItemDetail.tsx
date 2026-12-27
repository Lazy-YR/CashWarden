import { useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ChevronRight,
  Eye,
  EyeOff,
  FileCheck2,
  FileText,
  Paperclip,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import type { Category, Item, SavingKind } from '@/types'
import { formatBytes, formatDate, formatDateTime, formatINR, maskCode, parseAmountInput, todayISO } from '@/lib/format'
import { useApp } from '@/state/AppContext'
import { Button, Card, Field, IconButton, inputCls, OverlayScreen, Sheet, SubHeader } from '@/components/ui'
import { CategoryIcon, categoryLabel, cycleLabel, DeadlinePill, RedFlagCard, StatusPill } from '@/components/ItemCard'
import { ItemForm, type ItemFormValue } from '@/components/ItemForm'

type CompleteKind = 'subscription' | 'giftcard' | 'refund' | 'warranty' | 'other'

const COMPLETE_CONFIG: Record<
  CompleteKind,
  { status: Item['status']; saving: SavingKind; eWaste: number; actionKey: string; labelKey: string; amountKey: string; promptKey?: string }
> = {
  subscription: { status: 'cancelled', saving: 'subscription', eWaste: 0, actionKey: 'action_cancel_sub', labelKey: 'savings_cancel_label', amountKey: 'savings_amount' },
  giftcard: { status: 'redeemed', saving: 'giftcard', eWaste: 0, actionKey: 'action_redeem', labelKey: 'savings_gift_label', amountKey: 'savings_amount' },
  refund: { status: 'refunded', saving: 'refund', eWaste: 0, actionKey: 'action_refund', labelKey: 'savings_refund_label', amountKey: 'savings_amount' },
  warranty: { status: 'claimed', saving: 'warranty', eWaste: 1, actionKey: 'action_claimed', labelKey: 'savings_claim_label', amountKey: 'savings_repair_amount' },
  other: { status: 'completed', saving: 'other', eWaste: 0, actionKey: 'action_complete', labelKey: 'savings_logged', amountKey: 'savings_amount' },
}

function kindFromFile(file: File): 'image' | 'pdf' | 'sheet' | 'other' {
  const lower = file.name.toLowerCase()
  if (file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|bmp|gif)$/.test(lower)) return 'image'
  if (file.type === 'application/pdf' || lower.endsWith('.pdf')) return 'pdf'
  if (/\.(csv|xlsx|xls)$/.test(lower)) return 'sheet'
  return 'other'
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-border py-2.5 last:border-b-0">
      <span className="shrink-0 text-[0.8125rem] text-muted">{label}</span>
      <span className="min-w-0 break-words text-right text-[0.84375rem] font-medium leading-snug text-fg">{children}</span>
    </div>
  )
}

export function ItemDetail({
  itemId,
  onClose,
  onOpenDoc,
  onOpenClaim,
}: {
  itemId: string
  onClose: () => void
  onOpenDoc: (docId: string) => void
  onOpenClaim: (itemId: string) => void
}) {
  const { data, t, language, saveItem, deleteItem, addSaving, addDocument, toast } = useApp()
  const item = data.items.find((i) => i.id === itemId)
  const [editing, setEditing] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [completeKind, setCompleteKind] = useState<CompleteKind | null>(null)
  const [amountInput, setAmountInput] = useState('')
  const [savingBusy, setSavingBusy] = useState(false)
  const [revealCode, setRevealCode] = useState(false)
  const [attaching, setAttaching] = useState(false)
  const attachRef = useRef<HTMLInputElement | null>(null)

  const linkedDocs = useMemo(() => {
    if (!item) return []
    return data.docs.filter((d) => d.linkedItemId === item.id || item.documentIds.includes(d.id))
  }, [data.docs, item])

  if (!item) {
    return (
      <OverlayScreen>
        <SubHeader title={t('section_details')} onBack={onClose} />
        <div className="flex flex-1 items-center justify-center px-8 text-center">
          <p className="text-[0.9375rem] font-semibold text-fg">{t('nothing_here')}</p>
        </div>
      </OverlayScreen>
    )
  }

  if (editing) {
    const initial: ItemFormValue = { ...item }
    return (
      <OverlayScreen>
        <SubHeader title={t('action_edit')} onBack={() => setEditing(false)} />
        <div className="screen-scroll px-5 pb-10">
          <ItemForm
            initial={initial}
            submitLabel={t('save')}
            onSubmit={async (value) => {
              await saveItem({ ...item, ...value, id: item.id })
              toast(t('saved_ok'))
              setEditing(false)
            }}
            onCancel={() => setEditing(false)}
          />
        </div>
      </OverlayScreen>
    )
  }

  const expiryDaysLabel = (() => {
    if (!item.expiryDate) return t('no_expiry')
    return formatDate(item.expiryDate, language, 'long')
  })()

  const openComplete = (kind: CompleteKind) => {
    const config = COMPLETE_CONFIG[kind]
    let defaultAmount = 0
    if (kind === 'subscription' || kind === 'refund') defaultAmount = item.amount ?? 0
    if (kind === 'giftcard') defaultAmount = item.balance ?? item.amount ?? 0
    setAmountInput(defaultAmount ? String(defaultAmount) : '')
    setCompleteKind(kind)
    void config
  }

  const submitComplete = async () => {
    if (!completeKind) return
    const config = COMPLETE_CONFIG[completeKind]
    const amount = parseAmountInput(amountInput) ?? 0
    setSavingBusy(true)
    try {
      await saveItem({ ...item, status: config.status, statusAt: new Date().toISOString() })
      const label =
        completeKind === 'subscription'
          ? t('savings_cancel_label', { title: item.title })
          : completeKind === 'refund'
            ? t('savings_refund_label', { title: item.title })
            : completeKind === 'warranty'
              ? t('savings_claim_label', { title: item.title })
              : completeKind === 'giftcard'
                ? t('savings_gift_label')
                : t('action_complete')
      await addSaving({ amount, kind: config.saving, label, eWaste: config.eWaste })
      if (amount > 0) toast(t('savings_logged', { amount: formatINR(amount) }))
      if (config.eWaste > 0) setTimeout(() => toast(t('ewaste_logged')), amount > 0 ? 800 : 0)
      setCompleteKind(null)
    } catch (err) {
      console.error('[v0] Completing item failed', err)
      toast(t('process_failed'), 'error')
    } finally {
      setSavingBusy(false)
    }
  }

  const handleDelete = async () => {
    setDeleting(true)
    try {
      await deleteItem(item.id)
      toast(t('deleted_ok'))
      onClose()
    } catch (err) {
      console.error('[v0] Delete failed', err)
      toast(t('process_failed'), 'error')
      setDeleting(false)
    }
  }

  const handleAttach = async (file: File | undefined) => {
    if (!file) return
    const kind = kindFromFile(file)
    if (kind === 'other') {
      toast(t('process_failed'), 'error')
      return
    }
    setAttaching(true)
    try {
      const doc = await addDocument({ file, name: file.name || 'Attachment', mime: file.type, kind, linkedItemId: item.id, source: 'attach' })
      await saveItem({ ...item, documentIds: [...item.documentIds, doc.id] })
      toast(t('doc_added'))
    } catch (err) {
      console.error('[v0] Attach failed', err)
      toast(t('process_failed'), 'error')
    } finally {
      setAttaching(false)
    }
  }

  const activeActions: Array<{ kind: CompleteKind; actionKey: string; variant: 'primary' | 'outline' }> = []
  if (item.status === 'active') {
    if (item.category === 'subscription') activeActions.push({ kind: 'subscription', actionKey: 'action_cancel_sub', variant: 'primary' })
    if (item.category === 'giftcard') activeActions.push({ kind: 'giftcard', actionKey: 'action_redeem', variant: 'primary' })
    if (item.category === 'return') activeActions.push({ kind: 'refund', actionKey: 'action_refund', variant: 'primary' })
    if (item.category === 'warranty') activeActions.push({ kind: 'warranty', actionKey: 'action_claimed', variant: 'outline' })
    if (['insurance', 'amc', 'medicine', 'renewal'].includes(item.category)) activeActions.push({ kind: 'other', actionKey: 'action_complete', variant: 'primary' })
  }

  const config = completeKind ? COMPLETE_CONFIG[completeKind] : null

  return (
    <OverlayScreen>
      <SubHeader
        title={categoryLabel(item.category, t)}
        onBack={onClose}
        action={
          <IconButton label={t('action_edit')} onClick={() => setEditing(true)}>
            <Pencil className="h-[19px] w-[19px]" />
          </IconButton>
        }
      />
      <div className="screen-scroll px-5 pb-10">
        <div className="flex items-start gap-3.5">
          <CategoryIcon category={item.category} size="lg" />
          <div className="min-w-0 flex-1">
            <h1 className="text-balance text-[1.3125rem] font-extrabold leading-tight tracking-tight text-fg">{item.title}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <StatusPill status={item.status} t={t} />
              <DeadlinePill item={item} t={t} />
              {item.status !== 'active' && item.statusAt ? (
                <span className="text-[0.75rem] text-muted">{formatDate(item.statusAt.slice(0, 10), language)}</span>
              ) : null}
            </div>
          </div>
        </div>

        {item.category === 'warranty' ? (
          <Button size="lg" className="mt-4 w-full" onClick={() => onOpenClaim(item.id)}>
            <FileCheck2 className="h-5 w-5" />
            {t('action_build_kit')}
          </Button>
        ) : null}

        <Card className="mt-4 px-4 py-2">
          <DetailRow label={t('f_category')}>{categoryLabel(item.category, t)}</DetailRow>
          {item.brand ? <DetailRow label={t('f_brand')}>{item.brand}</DetailRow> : null}
          {item.store ? <DetailRow label={t('f_store')}>{item.store}</DetailRow> : null}
          {typeof item.amount === 'number' ? <DetailRow label={t('f_amount')}>{formatINR(item.amount)}</DetailRow> : null}
          {item.category === 'subscription' ? <DetailRow label={t('f_cycle')}>{cycleLabel(item.cycle, t)}</DetailRow> : null}
          {item.category === 'giftcard' && typeof item.balance === 'number' ? <DetailRow label={t('f_balance')}>{formatINR(item.balance)}</DetailRow> : null}
          {item.code ? (
            <DetailRow label={t('f_code')}>
              <span className="inline-flex items-center gap-1">
                <span className="font-mono text-[0.8125rem]">{revealCode ? item.code : maskCode(item.code)}</span>
                <button
                  type="button"
                  onClick={() => setRevealCode((v) => !v)}
                  aria-label={revealCode ? t('close') : t('view')}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-accent-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {revealCode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </span>
            </DetailRow>
          ) : null}
          {item.serial ? <DetailRow label={t('f_serial')}>{item.serial}</DetailRow> : null}
          {item.model ? <DetailRow label={t('f_model')}>{item.model}</DetailRow> : null}
          {item.purchaseDate ? <DetailRow label={t('f_purchase')}>{formatDate(item.purchaseDate, language, 'long')}</DetailRow> : null}
          <DetailRow label={t('f_expiry')}>{expiryDaysLabel}</DetailRow>
          <DetailRow label={t('f_lead')}>
            {typeof item.reminderLeadDays === 'number' ? item.reminderLeadDays : t('optional')}
          </DetailRow>
          {item.supportPhone ? (
            <DetailRow label={t('f_phone')}>
              <a href={`tel:${item.supportPhone.replace(/\s/g, '')}`} className="text-accent-text underline-offset-2 hover:underline">
                {item.supportPhone}
              </a>
            </DetailRow>
          ) : null}
          {item.supportEmail ? (
            <DetailRow label={t('f_email')}>
              <a href={`mailto:${item.supportEmail}`} className="break-all text-accent-text underline-offset-2 hover:underline">
                {item.supportEmail}
              </a>
            </DetailRow>
          ) : null}
        </Card>

        {item.notes ? (
          <section className="mt-4">
            <h2 className="px-1 text-[0.8125rem] font-bold uppercase tracking-[0.08em] text-muted">{t('section_notes')}</h2>
            <Card className="mt-2 px-4 py-3">
              <p className="whitespace-pre-wrap text-pretty text-[0.84375rem] leading-relaxed text-fg-soft">{item.notes}</p>
            </Card>
          </section>
        ) : null}

        {item.redFlags && item.redFlags.length > 0 ? (
          <section className="mt-5">
            <h2 className="px-1 text-[0.8125rem] font-bold uppercase tracking-[0.08em] text-muted">{t('section_flags')}</h2>
            <div className="mt-2 space-y-2.5">
              {item.redFlags.map((flag, index) => (
                <RedFlagCard key={`${flag.ruleId}-${index}`} flag={flag} />
              ))}
            </div>
          </section>
        ) : null}

        <section className="mt-5">
          <div className="flex items-center justify-between gap-2 px-1">
            <h2 className="text-[0.8125rem] font-bold uppercase tracking-[0.08em] text-muted">{t('section_docs')}</h2>
            <input
              ref={attachRef}
              type="file"
              accept="image/*,.pdf,.csv,.xlsx,.xls"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                void handleAttach(file)
              }}
            />
            <button
              type="button"
              onClick={() => attachRef.current?.click()}
              disabled={attaching}
              className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[0.78125rem] font-semibold text-accent-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
            >
              {attaching ? <RefreshCw className="h-3.5 w-3.5 animate-cw-spin" /> : <Paperclip className="h-3.5 w-3.5" />}
              {t('action_attach')}
            </button>
          </div>
          <div className="mt-2 space-y-2">
            {linkedDocs.length === 0 ? (
              <Card className="flex items-center gap-3 px-4 py-3.5">
                <FileText className="h-5 w-5 shrink-0 text-muted" />
                <p className="text-[0.8125rem] leading-snug text-muted">{t('claim_no_doc')}</p>
              </Card>
            ) : (
              linkedDocs.map((doc) => (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => onOpenDoc(doc.id)}
                  className="flex w-full items-center gap-3 rounded-[18px] border border-border bg-card px-3.5 py-3 text-left transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <FileText className="h-5 w-5 shrink-0 text-accent-text" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[0.84375rem] font-semibold text-fg">{doc.name}</span>
                    <span className="mt-0.5 block text-[0.75rem] text-muted">
                      {formatBytes(doc.size)}  ·  {formatDate(doc.createdAt.slice(0, 10), language)}
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted" />
                </button>
              ))
            )}
          </div>
        </section>

        {item.ocrText ? (
          <details className="mt-5 rounded-[20px] border border-border bg-card px-4 py-3">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[0.8125rem] font-bold uppercase tracking-[0.08em] text-muted">
              {t('section_ocr')}
              <Plus className="h-4 w-4" />
            </summary>
            <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words font-sans text-[0.78125rem] leading-relaxed text-fg-soft">{item.ocrText}</pre>
          </details>
        ) : null}

        {activeActions.length > 0 ? (
          <section className="mt-6 space-y-2">
            {activeActions.map((action) => (
              <Button
                key={action.kind}
                size="lg"
                variant={action.variant}
                className="w-full"
                onClick={() => openComplete(action.kind)}
              >
                {t(action.actionKey)}
              </Button>
            ))}
          </section>
        ) : null}

        <div className="mt-5">
          <Button variant="ghost" className="w-full text-danger" onClick={() => setDeleteOpen(true)}>
            <Trash2 className="h-4 w-4" />
            {t('action_delete')}
          </Button>
        </div>
      </div>

      <Sheet
        open={completeKind !== null}
        onClose={() => setCompleteKind(null)}
        title={t('savings_prompt_title')}
        footer={
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" onClick={() => setCompleteKind(null)} disabled={savingBusy}>
              {t('cancel')}
            </Button>
            <Button className="flex-1" onClick={() => void submitComplete()} disabled={savingBusy}>
              {savingBusy ? <RefreshCw className="h-4 w-4 animate-cw-spin" /> : null}
              {t('savings_confirm')}
            </Button>
          </div>
        }
      >
        <p className="pb-3 text-pretty text-sm leading-relaxed text-fg-soft">{t('savings_prompt_sub')}</p>
        <Field label={t(config?.amountKey ?? 'savings_amount')}>
          <input className={inputCls} value={amountInput} onChange={(e) => setAmountInput(e.target.value)} inputMode="decimal" placeholder="0" />
        </Field>
      </Sheet>

      <Sheet
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title={t('delete_title')}
        footer={
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" onClick={() => setDeleteOpen(false)} disabled={deleting}>
              {t('cancel')}
            </Button>
            <Button variant="danger" className="flex-1" onClick={() => void handleDelete()} disabled={deleting}>
              {deleting ? <RefreshCw className="h-4 w-4 animate-cw-spin" /> : null}
              {t('delete')}
            </Button>
          </div>
        }
      >
        <p className="pb-2 text-pretty text-sm leading-relaxed text-fg-soft">{t('delete_body')}</p>
      </Sheet>
    </OverlayScreen>
  )
}
