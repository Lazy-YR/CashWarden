import { useMemo, useState } from 'react'
import { Bell, CheckCircle2, ChevronRight, Lock, ReceiptText, Recycle, Repeat, ScanLine, Search, ShieldAlert, Wallet, X } from 'lucide-react'
import type { Category, Item } from '@/types'
import { daysUntil, formatINR } from '@/lib/format'
import { activeReminders, itemLeadDays, notificationPermission } from '@/lib/notifications'
import { useApp } from '@/state/AppContext'
import { Button, Card, Chip, EmptyState, IconButton, Sheet, Wordmark } from '@/components/ui'
import { CategoryIcon, ItemCard } from '@/components/ItemCard'
import { ProfileAvatar } from '@/components/ProfileAvatar'

type Filter = 'all' | 'warranty' | 'subscription' | 'giftcard' | 'return' | 'documents'

const FILTER_CATEGORIES: Record<Filter, Category[] | null> = {
  all: null,
  warranty: ['warranty'],
  subscription: ['subscription'],
  giftcard: ['giftcard'],
  return: ['return'],
  documents: ['insurance', 'amc', 'medicine', 'renewal'],
}

function filterLabel(filter: Filter, t: (key: string) => string): string {
  if (filter === 'all') return t('cat_all')
  if (filter === 'documents') return t('cat_documents')
  return t(`cat_${filter}`)
}

const RECURRING_CATEGORIES: Category[] = ['subscription', 'renewal', 'amc', 'insurance']
const MONTHLY_FACTOR: Record<NonNullable<Item['cycle']>, number> = {
  weekly: 52 / 12,
  monthly: 1,
  quarterly: 1 / 3,
  yearly: 1 / 12,
}

/** What active subscriptions, renewals and cover cost per month, normalised across billing cycles. */
function monthlyRecurringSpend(items: Item[]): number {
  return items
    .filter((item) => item.status === 'active' && RECURRING_CATEGORIES.includes(item.category) && typeof item.amount === 'number' && item.amount > 0)
    .reduce((sum, item) => {
      const fallbackCycle: NonNullable<Item['cycle']> = item.category === 'amc' || item.category === 'insurance' ? 'yearly' : 'monthly'
      const cycle = item.cycle ?? fallbackCycle
      return sum + (item.amount ?? 0) * MONTHLY_FACTOR[cycle]
    }, 0)
}

function sortByUrgency(a: Item, b: Item): number {
  const aActive = a.status === 'active' ? 0 : 1
  const bActive = b.status === 'active' ? 0 : 1
  if (aActive !== bActive) return aActive - bActive
  const da = daysUntil(a.expiryDate)
  const db = daysUntil(b.expiryDate)
  if (da === null && db === null) return b.createdAt.localeCompare(a.createdAt)
  if (da === null) return 1
  if (db === null) return -1
  return da - db
}

export function HomeScreen({
  onOpenItem,
  onOpenSearch,
  onOpenGuard,
  onOpenProfile,
  onScan,
}: {
  onOpenItem: (id: string) => void
  onOpenSearch: () => void
  onOpenGuard: () => void
  onOpenProfile: () => void
  onScan: () => void
}) {
  const { data, activeProfile, language, t, saveItem, requestReminderPermission, toast, lock } = useApp()
  const [filter, setFilter] = useState<Filter>('all')
  const [inboxOpen, setInboxOpen] = useState(false)
  const [notifState, setNotifState] = useState<NotificationPermission | 'unsupported'>(() => notificationPermission())
  const [dismissingId, setDismissingId] = useState<string | null>(null)

  const reminders = useMemo(() => activeReminders(data.items), [data.items])

  const openInbox = () => {
    setNotifState(notificationPermission())
    setInboxOpen(true)
  }

  const dismissReminder = async (item: Item) => {
    if (!item.expiryDate) return
    setDismissingId(item.id)
    try {
      await saveItem({ ...item, reminderDismissedFor: item.expiryDate })
      toast(t('inbox_dismissed'))
    } catch (err) {
      console.error('[v0] Dismiss reminder failed', err)
      toast(t('process_failed'), 'error')
    } finally {
      setDismissingId(null)
    }
  }

  const reminderWhen = (days: number) => {
    if (days < 0) return t('overdue_by', { n: Math.abs(days) })
    if (days === 0) return t('due_today')
    if (days === 1) return t('day_left')
    return t('days_left', { n: days })
  }

  const enableReminders = async () => {
    const ok = await requestReminderPermission()
    setNotifState(notificationPermission())
    if (ok) toast(t('sec_notif_on'))
    else toast(t('inbox_notif_denied'), 'error')
  }

  const totalSaved = useMemo(() => data.savings.reduce((sum, s) => sum + s.amount, 0), [data.savings])
  const ewaste = useMemo(() => data.savings.reduce((sum, s) => sum + (s.eWaste || 0), 0), [data.savings])
  const monthlySpend = useMemo(() => monthlyRecurringSpend(data.items), [data.items])

  const lockNow = () => {
    lock()
    toast(t('locked_ok'))
  }

  const activeItems = data.items.filter((i) => i.status === 'active')

  const counts = useMemo(() => {
    const make = (cats: Category[] | null) => (cats ? activeItems.filter((i) => cats.includes(i.category)).length : activeItems.length)
    return {
      all: make(null),
      warranty: make(FILTER_CATEGORIES.warranty),
      subscription: make(FILTER_CATEGORIES.subscription),
      giftcard: make(FILTER_CATEGORIES.giftcard),
      return: make(FILTER_CATEGORIES.return),
      documents: make(FILTER_CATEGORIES.documents),
    } as Record<Filter, number>
  }, [activeItems])

  const filtered = useMemo(() => {
    const cats = FILTER_CATEGORIES[filter]
    return data.items.filter((i) => !cats || cats.includes(i.category)).sort(sortByUrgency)
  }, [data.items, filter])

  const upcoming = useMemo(() => {
    const rows = activeItems
      .map((item) => ({ item, days: daysUntil(item.expiryDate) }))
      .filter((row): row is { item: Item; days: number } => row.days !== null && row.days <= 30)
      .sort((a, b) => a.days - b.days)
    return rows
  }, [activeItems])

  const groups = useMemo(
    () => [
      { key: 'overdue', label: t('overdue'), rows: upcoming.filter((r) => r.days < 0) },
      { key: '48h', label: t('next_48h'), rows: upcoming.filter((r) => r.days >= 0 && r.days <= 2) },
      { key: '7d', label: t('next_7d'), rows: upcoming.filter((r) => r.days >= 3 && r.days <= 7) },
      { key: '30d', label: t('next_30d'), rows: upcoming.filter((r) => r.days >= 8 && r.days <= 30) },
    ].filter((g) => g.rows.length > 0),
    [upcoming, t],
  )

  const flagCount = useMemo(() => {
    const itemFlags = data.items.reduce((sum, i) => sum + (i.redFlags?.length ?? 0), 0)
    const docFlags = data.docs.reduce((sum, d) => sum + (d.linkedItemId ? 0 : (d.redFlags?.length ?? 0)), 0)
    return itemFlags + docFlags
  }, [data.items, data.docs])
  const openAlerts = data.alerts.filter((a) => a.status === 'open').length
  const guardTotal = flagCount + openAlerts

  return (
    <div
      className="screen-scroll px-5"
      style={{ paddingTop: 'max(16px, env(safe-area-inset-top))', paddingBottom: '122px' }}
    >
      <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <Wordmark style={{ fontSize: 'clamp(19px, 1.375rem, 23px)' }} />
        <div className="flex min-w-0 items-center gap-0.5">
          <div className="relative">
            <IconButton
              label={reminders.length > 0 ? `${t('inbox_open')}, ${t('inbox_count', { n: reminders.length })}` : t('inbox_open')}
              onClick={openInbox}
            >
              <Bell className="h-[21px] w-[21px]" />
            </IconButton>
            {reminders.length > 0 ? (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-0.5 top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-danger px-1 text-[0.625rem] font-bold leading-none text-plate"
              >
                {reminders.length > 9 ? '9+' : reminders.length}
              </span>
            ) : null}
          </div>
          <IconButton label={t('search_title')} onClick={onOpenSearch}>
            <Search className="h-[21px] w-[21px]" />
          </IconButton>
          <IconButton label={t('sec_lock_now')} onClick={lockNow}>
            <Lock className="h-[20px] w-[20px]" />
          </IconButton>
          <button
            type="button"
            onClick={onOpenProfile}
            aria-label={activeProfile?.name ?? t('set_profile')}
            className="ml-0.5 flex shrink-0 items-center justify-center rounded-full transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            <ProfileAvatar
              name={activeProfile?.name ?? ''}
              color={activeProfile?.avatarColor ?? '#14452F'}
              image={activeProfile?.avatarImage}
              preset={activeProfile?.avatarPreset}
              size={38}
            />
          </button>
        </div>
      </header>

      <section
        aria-label={t('saved_total')}
        className="mt-4 overflow-hidden rounded-[26px] bg-accent px-5 pb-4 pt-5 text-accent-ink"
        style={{ boxShadow: '0 22px 44px -28px var(--accent)' }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[0.75rem] font-bold uppercase tracking-[0.14em] opacity-75">{t('saved_total')}</p>
            <p className="tabular mt-2 text-[2.125rem] font-extrabold leading-none tracking-tight">{formatINR(totalSaved)}</p>
          </div>
          <span
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
            style={{ background: 'color-mix(in srgb, var(--accent-ink) 16%, transparent)' }}
          >
            <Wallet className="h-5 w-5" />
          </span>
        </div>
        {totalSaved === 0 ? <p className="mt-3 text-pretty text-[0.8125rem] leading-relaxed opacity-85">{t('savings_empty_title')}</p> : null}
        <div
          className="mt-4 flex items-center justify-between gap-3 border-t pt-3.5"
          style={{ borderColor: 'color-mix(in srgb, var(--accent-ink) 18%, transparent)' }}
        >
          <span className="flex min-w-0 items-center gap-2 text-[0.8125rem] font-medium">
            <Recycle className="h-4 w-4 shrink-0" style={{ color: 'var(--highlight)' }} />
            <span className="text-pretty leading-snug">{t('ewaste_saved')}</span>
          </span>
          <span className="tabular shrink-0 text-[0.90625rem] font-bold">
            {ewaste} {t('ewaste_unit')}
          </span>
        </div>
        <div
          className="mt-3 flex items-center justify-between gap-3 border-t pt-3.5"
          style={{ borderColor: 'color-mix(in srgb, var(--accent-ink) 18%, transparent)' }}
        >
          <span className="flex min-w-0 items-center gap-2 text-[0.8125rem] font-medium">
            <Repeat className="h-4 w-4 shrink-0" style={{ color: 'var(--highlight)' }} />
            <span className="text-pretty leading-snug">{t('monthly_spend')}</span>
          </span>
          <span className="tabular shrink-0 text-[0.90625rem] font-bold">
            {formatINR(monthlySpend)}
            <span className="text-[0.71875rem] font-semibold opacity-80"> {t('per_month')}</span>
          </span>
        </div>
      </section>

      {totalSaved === 0 ? <p className="mt-2.5 px-1 text-pretty text-[0.78125rem] leading-relaxed text-muted">{t('savings_empty_body')}</p> : null}

      {data.items.length === 0 ? (
        <div className="mt-3">
          <EmptyState
            icon={<ReceiptText className="h-7 w-7" />}
            title={t('empty_home_title')}
            body={t('empty_home_body')}
            action={
              <Button size="lg" className="w-full" onClick={onScan}>
                <ScanLine className="h-5 w-5" />
                {t('scan_first_bill')}
              </Button>
            }
          />
        </div>
      ) : (
        <>
          <div className="-mx-5 mt-5 flex gap-2 overflow-x-auto px-5 pb-1" role="group" aria-label={t('tracked_items')}>
            {(['all', 'warranty', 'subscription', 'giftcard', 'return', 'documents'] as Filter[]).map((f) => (
              <Chip key={f} active={filter === f} count={counts[f]} onClick={() => setFilter(f)}>
                {filterLabel(f, t)}
              </Chip>
            ))}
          </div>

          <section className="mt-5" aria-label={t('coming_soon')}>
            <h2 className="px-0.5 text-[1rem] font-bold tracking-tight text-fg">{t('coming_soon')}</h2>
            {groups.length === 0 ? (
              <div className="mt-2.5 flex items-center gap-2.5 rounded-[20px] border border-border bg-card px-4 py-3.5" style={{ boxShadow: 'var(--shadow-card)' }}>
                <CheckCircle2 className="h-5 w-5 shrink-0 text-accent-text" />
                <p className="text-pretty text-[0.84375rem] leading-snug text-fg-soft">{t('all_caught_up')}</p>
              </div>
            ) : (
              <div className="mt-2 space-y-3">
                {groups.map((group) => (
                  <div key={group.key}>
                    <p className="mb-1.5 px-0.5 text-[0.71875rem] font-bold uppercase tracking-[0.1em] text-muted">{group.label}</p>
                    <div className="space-y-2">
                      {group.rows.map(({ item }) => (
                        <ItemCard key={item.id} item={item} lang={language} t={t} onOpen={onOpenItem} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {guardTotal > 0 ? (
            <button
              type="button"
              onClick={onOpenGuard}
              className="mt-4 flex w-full items-center gap-3 rounded-[20px] border border-border bg-card px-4 py-3 text-left transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              style={{ boxShadow: 'var(--shadow-card)' }}
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-warn-soft text-warn">
                <ShieldAlert className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1 text-[0.84375rem] font-semibold leading-snug text-fg">{t('guard_summary', { n: guardTotal })}</span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted" />
            </button>
          ) : null}

          <section className="mt-6" aria-label={t('tracked_items')}>
            <div className="flex items-baseline justify-between gap-2 px-0.5">
              <h2 className="text-[1rem] font-bold tracking-tight text-fg">{t('tracked_items')}</h2>
              <span className="text-[0.78125rem] font-medium text-muted">
                {data.items.length === 1 ? t('item_count_one') : t('items_count', { n: data.items.length })}
              </span>
            </div>
            {filtered.length === 0 ? (
              <Card className="mt-2.5 px-4 py-4 text-center">
                <p className="text-[0.875rem] font-semibold text-fg">{t('nothing_here')}</p>
                <p className="mt-1 text-[0.78125rem] leading-snug text-muted">{t('nothing_here_sub')}</p>
              </Card>
            ) : (
              <div className="mt-2 space-y-2">
                {filtered.map((item) => (
                  <ItemCard key={item.id} item={item} lang={language} t={t} onOpen={onOpenItem} />
                ))}
              </div>
            )}
          </section>
        </>
      )}

      <Sheet open={inboxOpen} onClose={() => setInboxOpen(false)} title={t('inbox_title')}>
        <div className="pb-1">
          {notifState === 'granted' ? (
            <p className="mb-3 rounded-2xl bg-success-soft px-3.5 py-2.5 text-pretty text-[0.78125rem] leading-relaxed text-success">{t('inbox_note_on')}</p>
          ) : (
            <div className="mb-3 rounded-2xl bg-bg px-3.5 py-2.5">
              <p className="text-pretty text-[0.78125rem] leading-relaxed text-muted">
                {notifState === 'denied' ? t('inbox_notif_denied') : t('inbox_note_off')}
              </p>
              {notifState === 'default' ? (
                <Button size="sm" variant="soft" className="mt-2.5" onClick={() => void enableReminders()}>
                  {t('inbox_turn_on')}
                </Button>
              ) : null}
            </div>
          )}

          {reminders.length === 0 ? (
            <div className="flex flex-col items-center px-2 py-6 text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-[20px] bg-accent-soft text-accent-text">
                <Bell className="h-6 w-6" />
              </span>
              <h3 className="mt-3 text-balance text-[0.96875rem] font-bold leading-snug text-fg">{t('inbox_empty_title')}</h3>
              <p className="mt-1.5 max-w-[290px] text-pretty text-[0.8125rem] leading-relaxed text-muted">{t('inbox_empty_body')}</p>
            </div>
          ) : (
            <div className="space-y-2">
              {reminders.map((item) => {
                const days = daysUntil(item.expiryDate) ?? 0
                return (
                  <div key={item.id} className="flex items-center gap-2 rounded-[18px] border border-border bg-card p-2 pl-3">
                    <button
                      type="button"
                      onClick={() => {
                        setInboxOpen(false)
                        onOpenItem(item.id)
                      }}
                      className="flex min-w-0 flex-1 items-center gap-3 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-xl"
                    >
                      <CategoryIcon category={item.category} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-2 block text-[0.84375rem] font-semibold leading-snug text-fg">{item.title}</span>
                        <span className={`mt-0.5 block text-[0.75rem] font-medium leading-snug ${days < 0 ? 'text-danger' : 'text-muted'}`}>
                          {reminderWhen(days)}  ·  {t('inbox_before', { n: itemLeadDays(item) })}
                        </span>
                      </span>
                    </button>
                    <IconButton
                      label={`${t('inbox_dismiss')}: ${item.title}`}
                      disabled={dismissingId === item.id}
                      onClick={() => void dismissReminder(item)}
                      className="h-10 w-10 shrink-0"
                    >
                      <X className="h-4 w-4" />
                    </IconButton>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </Sheet>
    </div>
  )
}
