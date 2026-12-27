import { useMemo, useState } from 'react'
import {
  ChevronRight,
  Cloud,
  Copy,
  FileCheck2,
  Flag,
  ListChecks,
  Plus,
  RefreshCw,
  Share2,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react'
import type { GuardAlert, RedFlag } from '@/types'
import { formatDate, formatINR, parseAmountInput } from '@/lib/format'
import { ruleById } from '@/lib/redFlags'
import { sortAlerts } from '@/lib/alerts'
import { analyzeRedFlagsWithAI } from '@/lib/ai'
import { shareText } from '@/lib/capacitorBridge'
import { buildRedFlagActionPlan, draftBillingDispute } from '@/lib/offlineAssistant'
import { languageInfo } from '@/lib/i18n'
import { useApp } from '@/state/AppContext'
import { Button, Card, EmptyState, Field, inputCls, Segmented, Sheet } from '@/components/ui'
import { CategoryIcon, DeadlinePill, RedFlagCard } from '@/components/ItemCard'

type GuardTab = 'flags' | 'alerts' | 'kits'

interface FlagEntry {
  flag: RedFlag
  source: string
  type: 'item' | 'doc'
  id: string
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // fallback below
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

function AlertKindIcon({ kind }: { kind: GuardAlert['kind'] }) {
  const cls = 'h-5 w-5'
  if (kind === 'duplicate') {
    return (
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-danger-soft text-danger">
        <Copy className={cls} />
      </span>
    )
  }
  if (kind === 'repeat') {
    return (
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-warn-soft text-warn">
        <RefreshCw className={cls} />
      </span>
    )
  }
  return (
    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-warn-soft text-warn">
      <TrendingUp className={cls} />
    </span>
  )
}

export function GuardScreen({
  onOpenItem,
  onOpenDoc,
  onOpenClaim,
  onAdd,
}: {
  onOpenItem: (id: string) => void
  onOpenDoc: (id: string) => void
  onOpenClaim: (itemId: string) => void
  onAdd: () => void
}) {
  const { data, activeProfile, t, language, resolveAlert, ignoreAlert, toast } = useApp()
  const [tab, setTab] = useState<GuardTab>('flags')
  const [resolveTarget, setResolveTarget] = useState<GuardAlert | null>(null)
  const [resolveAmount, setResolveAmount] = useState('')
  const [resolving, setResolving] = useState(false)
  const [cloudBusy, setCloudBusy] = useState(false)
  const [cloudResult, setCloudResult] = useState('')
  const [showActionPlan, setShowActionPlan] = useState(false)

  const [disputeTarget, setDisputeTarget] = useState<GuardAlert | null>(null)
  const [disputeDraft, setDisputeDraft] = useState('')

  const flagEntries = useMemo<FlagEntry[]>(() => {
    const rows: FlagEntry[] = []
    for (const item of data.items) {
      for (const flag of item.redFlags ?? []) rows.push({ flag, source: item.title, type: 'item', id: item.id })
    }
    for (const doc of data.docs) {
      if (doc.linkedItemId) continue
      for (const flag of doc.redFlags ?? []) rows.push({ flag, source: doc.name, type: 'doc', id: doc.id })
    }
    return rows.sort((a, b) => (a.flag.severity === b.flag.severity ? 0 : a.flag.severity === 'high' ? -1 : 1))
  }, [data.items, data.docs])

  const actionPlan = useMemo(
    () => buildRedFlagActionPlan(flagEntries, language),
    [flagEntries, language],
  )

  const alerts = useMemo(() => sortAlerts(data.alerts), [data.alerts])
  const openAlertCount = alerts.filter((a) => a.status === 'open').length

  const warrantyItems = useMemo(
    () =>
      data.items
        .filter((i) => i.category === 'warranty')
        .sort((a, b) => {
          const aActive = a.status === 'active' ? 0 : 1
          const bActive = b.status === 'active' ? 0 : 1
          if (aActive !== bActive) return aActive - bActive
          return (a.expiryDate ?? '9999').localeCompare(b.expiryDate ?? '9999')
        }),
    [data.items],
  )

  const hasCloud = data.ai.apiKey.trim().length > 0

  const buildFlagText = () => {
    const lines = flagEntries.slice(0, 14).map((entry) => {
      const rule = ruleById(entry.flag.ruleId)
      const title = rule ? rule.titles.en : entry.flag.ruleId
      return `- ${title}: "${entry.flag.excerpt}" (${entry.source})`
    })
    return lines.join('\n')
  }

  const askCloud = async () => {
    setCloudBusy(true)
    setCloudResult('')
    try {
      const text = `A consumer protection checker found these clauses in bills and warranties:\n\n${buildFlagText()}`
      const answer = await analyzeRedFlagsWithAI(data.ai, text, languageInfo(language).name)
      setCloudResult(answer)
      toast(t('tier3_cloud_done'))
    } catch (err) {
      toast(t('tier3_cloud_failed', { error: err instanceof Error ? err.message : 'error' }), 'error')
    } finally {
      setCloudBusy(false)
    }
  }

  const openDisputeDraft = (alert: GuardAlert) => {
    const drafted = draftBillingDispute({
      alert,
      userName: activeProfile?.name ?? '',
      amountFormatted: formatINR(alert.amount),
      avgFormatted: formatINR(alert.avgAmount ?? 0),
      datesFormatted: alert.dates.map((d) => formatDate(d, language)).join(', '),
    })
    setDisputeTarget(alert)
    setDisputeDraft(drafted)
  }

  const openResolve = (alert: GuardAlert) => {
    setResolveTarget(alert)
    setResolveAmount(String(alert.amount))
  }

  const submitResolve = async () => {
    if (!resolveTarget) return
    const amount = parseAmountInput(resolveAmount) ?? resolveTarget.amount
    setResolving(true)
    try {
      await resolveAlert(resolveTarget.id, amount)
      toast(t('alert_saved', { amount: formatINR(amount) }))
      setResolveTarget(null)
    } catch (err) {
      console.error('[v0] Resolve alert failed', err)
      toast(t('process_failed'), 'error')
    } finally {
      setResolving(false)
    }
  }

  const alertTitle = (alert: GuardAlert) => {
    if (alert.kind === 'duplicate') return t('alert_duplicate_title')
    if (alert.kind === 'repeat') return t('alert_repeat_title')
    return t('alert_spike_title')
  }

  const alertBody = (alert: GuardAlert) => {
    if (alert.kind === 'duplicate') {
      const dates = alert.dates.map((d) => formatDate(d, language)).join(', ')
      return t('alert_duplicate_body', { merchant: alert.merchant, amount: formatINR(alert.amount), dates })
    }
    if (alert.kind === 'repeat') {
      return t('alert_repeat_body', { merchant: alert.merchant, amount: formatINR(alert.amount), count: alert.count ?? alert.dates.length })
    }
    return t('alert_spike_body', {
      merchant: alert.merchant,
      amount: formatINR(alert.amount),
      avg: formatINR(alert.avgAmount ?? 0),
      percent: alert.percent ?? 0,
    })
  }

  return (
    <div className="screen-scroll px-5" style={{ paddingTop: 'max(16px, env(safe-area-inset-top))', paddingBottom: '122px' }}>
      <header>
        <h1 className="text-[1.5rem] font-extrabold leading-tight tracking-tight text-fg">{t('guard_title')}</h1>
        <p className="mt-1 text-[0.8125rem] text-muted">{t('guard_sub')}</p>
      </header>

      <Segmented
        className="mt-4"
        value={tab}
        onChange={setTab}
        ariaLabel={t('guard_title')}
        options={[
          { value: 'flags', label: t('seg_flags') },
          { value: 'alerts', label: `${t('seg_alerts')}${openAlertCount ? ` (${openAlertCount})` : ''}` },
          { value: 'kits', label: t('seg_kits') },
        ]}
      />

      {tab === 'flags' ? (
        <div className="mt-4">
          {flagEntries.length === 0 ? (
            <EmptyState
              icon={<Flag className="h-7 w-7" />}
              title={t('flags_empty_title')}
              body={t('flags_empty_body')}
              action={
                <Button size="lg" className="w-full" onClick={onAdd}>
                  <Plus className="h-5 w-5" />
                  {t('add')}
                </Button>
              }
            />
          ) : (
            <>
              <div className="mb-3 space-y-2">
                <Button variant="soft" className="w-full" onClick={() => setShowActionPlan((v) => !v)}>
                  <ListChecks className="h-4 w-4" />
                  {showActionPlan ? 'Hide offline action plan' : 'Show offline action plan'}
                </Button>
                {hasCloud ? (
                  <Button variant="outline" className="w-full" onClick={() => void askCloud()} disabled={cloudBusy}>
                    {cloudBusy ? <RefreshCw className="h-4 w-4 animate-cw-spin" /> : <Cloud className="h-4 w-4" />}
                    {cloudBusy ? t('tier3_testing') : t('tier3_cloud_analyze')}
                  </Button>
                ) : null}
                {showActionPlan && actionPlan ? (
                  <Card className="p-4">
                    <p className="flex items-center gap-1.5 text-[0.75rem] font-bold uppercase tracking-[0.08em] text-muted">
                      <ListChecks className="h-3.5 w-3.5" />
                      Top fine-print actions (Offline)
                    </p>
                    <p className="mt-2 whitespace-pre-wrap text-pretty text-[0.84375rem] leading-relaxed text-fg-soft">{actionPlan}</p>
                  </Card>
                ) : null}
                {cloudResult ? (
                  <Card className="p-4">
                    <p className="flex items-center gap-1.5 text-[0.75rem] font-bold uppercase tracking-[0.08em] text-muted">
                      <Cloud className="h-3.5 w-3.5" />
                      Tier 2 · Cloud AI (BYOK)
                    </p>
                    <p className="mt-2 whitespace-pre-wrap text-pretty text-[0.84375rem] leading-relaxed text-fg-soft">{cloudResult}</p>
                  </Card>
                ) : null}
              </div>
              <div className="space-y-2.5">
                {flagEntries.map((entry, index) => (
                  <RedFlagCard
                    key={`${entry.type}-${entry.id}-${entry.flag.ruleId}-${index}`}
                    flag={entry.flag}
                    source={t('from_source', { source: entry.source })}
                    onSource={() => (entry.type === 'item' ? onOpenItem(entry.id) : onOpenDoc(entry.id))}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      ) : null}

      {tab === 'alerts' ? (
        <div className="mt-4">
          {alerts.length === 0 ? (
            <EmptyState
              icon={<ShieldCheck className="h-7 w-7" />}
              title={t('alerts_empty_title')}
              body={t('alerts_empty_body')}
              action={
                <Button size="lg" className="w-full" onClick={onAdd}>
                  <Plus className="h-5 w-5" />
                  {t('add_file')}
                </Button>
              }
            />
          ) : (
            <div className="space-y-2.5">
              {alerts.map((alert) => (
                <Card key={alert.id} className={`p-4 ${alert.status !== 'open' ? 'opacity-70' : ''}`}>
                  <div className="flex items-start gap-3">
                    <AlertKindIcon kind={alert.kind} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <h3 className="min-w-0 flex-1 text-[0.90625rem] font-bold leading-snug text-fg">{alertTitle(alert)}</h3>
                        {alert.status !== 'open' ? (
                          <span className="inline-flex shrink-0 rounded-full border border-border bg-bg px-2.5 py-1 text-[0.6875rem] font-semibold text-muted">
                            {alert.status === 'resolved' ? t('alert_resolved') : t('alert_ignored')}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1.5 text-pretty text-[0.8125rem] leading-relaxed text-fg-soft">{alertBody(alert)}</p>
                      {alert.status === 'resolved' && typeof alert.savedAmount === 'number' && alert.savedAmount > 0 ? (
                        <p className="mt-2 text-[0.8125rem] font-bold text-success">{t('alert_saved', { amount: formatINR(alert.savedAmount) })}</p>
                      ) : null}
                      {alert.status === 'open' ? (
                        <div className="mt-3 flex flex-wrap gap-2">
                          <Button size="sm" onClick={() => openResolve(alert)}>
                            {t('alert_resolve')}
                          </Button>
                          <Button size="sm" variant="soft" onClick={() => openDisputeDraft(alert)}>
                            <Sparkles className="h-3.5 w-3.5" />
                            Draft dispute
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              void ignoreAlert(alert.id).then(() => toast(t('alert_ignored')))
                            }}
                          >
                            {t('alert_ignore')}
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {tab === 'kits' ? (
        <div className="mt-4">
          {warrantyItems.length === 0 ? (
            <EmptyState
              icon={<FileCheck2 className="h-7 w-7" />}
              title={t('kits_empty_title')}
              body={t('kits_empty_body')}
              action={
                <Button size="lg" className="w-full" onClick={onAdd}>
                  <Plus className="h-5 w-5" />
                  {t('add')}
                </Button>
              }
            />
          ) : (
            <div className="space-y-2.5">
              {warrantyItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onOpenClaim(item.id)}
                  className="flex w-full items-center gap-3 rounded-[20px] border border-border bg-card px-3.5 py-3 text-left transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  style={{ boxShadow: 'var(--shadow-card)' }}
                >
                  <CategoryIcon category="warranty" />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 block text-[0.90625rem] font-semibold leading-snug text-fg">{item.title}</span>
                    <span className="mt-1 block text-[0.78125rem] text-muted">
                      {[item.brand, item.store, typeof item.amount === 'number' ? formatINR(item.amount) : null].filter(Boolean).join('  ·  ')}
                    </span>
                    <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <DeadlinePill item={item} t={t} />
                      <span className="inline-flex items-center gap-0.5 text-[0.75rem] font-semibold text-accent-text">
                        {t('kit_open')}
                        <ChevronRight className="h-3.5 w-3.5" />
                      </span>
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}

      <Sheet
        open={resolveTarget !== null}
        onClose={() => setResolveTarget(null)}
        title={t('resolve_title')}
        footer={
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" onClick={() => setResolveTarget(null)} disabled={resolving}>
              {t('cancel')}
            </Button>
            <Button className="flex-1" onClick={() => void submitResolve()} disabled={resolving}>
              {resolving ? <RefreshCw className="h-4 w-4 animate-cw-spin" /> : null}
              {t('resolve_save')}
            </Button>
          </div>
        }
      >
        <p className="pb-3 text-pretty text-sm leading-relaxed text-fg-soft">{t('resolve_sub')}</p>
        <Field label={t('savings_amount')}>
          <input className={inputCls} value={resolveAmount} onChange={(e) => setResolveAmount(e.target.value)} inputMode="decimal" />
        </Field>
      </Sheet>

      <Sheet
        open={disputeTarget !== null}
        onClose={() => setDisputeTarget(null)}
        title={disputeTarget ? `Dispute: ${disputeTarget.merchant}` : 'Dispute message'}
        footer={
          <div className="flex gap-2">
            <Button
              variant="outline"
              className="flex-1"
              disabled={!disputeDraft}
              onClick={async () => {
                const ok = await copyText(disputeDraft)
                toast(ok ? t('claim_copied') : t('process_failed'), ok ? 'default' : 'error')
              }}
            >
              <Copy className="h-4 w-4" />
              {t('claim_copy')}
            </Button>
            <Button
              className="flex-1"
              disabled={!disputeDraft}
              onClick={async () => {
                await shareText(`Billing dispute - ${disputeTarget?.merchant ?? ''}`, disputeDraft)
              }}
            >
              <Share2 className="h-4 w-4" />
              Share
            </Button>
          </div>
        }
      >
        <div className="space-y-2.5 pb-1">
          <p className="text-[0.78125rem] text-muted">Ready to copy or share with support or your bank (generated offline):</p>
          <textarea
            className={`${inputCls} min-h-[210px] resize-y py-3 text-[0.84375rem] leading-relaxed`}
            value={disputeDraft}
            onChange={(e) => setDisputeDraft(e.target.value)}
          />
        </div>
      </Sheet>
    </div>
  )
}
