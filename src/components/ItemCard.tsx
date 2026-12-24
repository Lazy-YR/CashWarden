import {
  CalendarDays,
  CreditCard,
  Gift,
  Pill,
  Receipt,
  RotateCcw,
  Shield,
  ShieldCheck,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import { CATEGORY_META, type Category, type Item, type LanguageCode, type RedFlag } from '@/types'
import { cn, daysUntil, formatDate, formatINR } from '@/lib/format'
import { ruleById } from '@/lib/redFlags'
import { useApp } from '@/state/AppContext'

const CATEGORY_ICONS: Record<Category, LucideIcon> = {
  warranty: ShieldCheck,
  subscription: CreditCard,
  return: RotateCcw,
  giftcard: Gift,
  insurance: Shield,
  amc: Wrench,
  medicine: Pill,
  renewal: Receipt,
}

export function CategoryIcon({ category, size = 'md' }: { category: Category; size?: 'sm' | 'md' | 'lg' }) {
  const Icon = CATEGORY_ICONS[category] ?? CalendarDays
  const color = CATEGORY_META[category]?.color ?? '#14452F'
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center',
        size === 'sm' && 'h-8 w-8 rounded-xl',
        size === 'md' && 'h-11 w-11 rounded-2xl',
        size === 'lg' && 'h-12 w-12 rounded-2xl',
      )}
      style={{
        background: `color-mix(in srgb, ${color} 15%, var(--card))`,
        color: `color-mix(in srgb, ${color} 62%, var(--fg))`,
      }}
    >
      <Icon className={cn(size === 'sm' ? 'h-4 w-4' : size === 'lg' ? 'h-6 w-6' : 'h-5 w-5')} />
    </span>
  )
}

export function categoryLabel(category: Category, t: (key: string) => string): string {
  return t(`cat_${category}`)
}

export function cycleLabel(cycle: Item['cycle'], t: (key: string) => string): string {
  if (cycle === 'weekly') return t('cycle_weekly')
  if (cycle === 'quarterly') return t('cycle_quarterly')
  if (cycle === 'yearly') return t('cycle_yearly')
  return t('cycle_monthly')
}

export function statusLabel(status: Item['status'], t: (key: string) => string): string {
  return t(`status_${status}`)
}

export function StatusPill({ status, t }: { status: Item['status']; t: (key: string) => string }) {
  const active = status === 'active'
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[0.6875rem] font-semibold leading-none',
        active ? 'bg-accent-soft text-accent-text' : 'border border-border bg-bg text-muted',
      )}
    >
      {statusLabel(status, t)}
    </span>
  )
}

export function DeadlinePill({ item, t, className }: { item: Item; t: (key: string, vars?: Record<string, string | number>) => string; className?: string }) {
  if (item.status !== 'active' || !item.expiryDate) return null
  const days = daysUntil(item.expiryDate)
  if (days === null) return null
  let label = ''
  let tone = 'bg-accent-soft text-accent-text'
  if (days < 0) {
    label = t('overdue')
    tone = 'bg-danger-soft text-danger'
  } else if (days === 0) {
    label = t('due_today')
    tone = 'bg-warn-soft text-warn'
  } else if (days === 1) {
    label = t('day_left')
    tone = days <= 2 ? 'bg-warn-soft text-warn' : 'bg-accent-soft text-accent-text'
  } else {
    label = t('days_left', { n: days })
    tone = days <= 2 ? 'bg-warn-soft text-warn' : 'bg-accent-soft text-accent-text'
  }
  return <span className={cn('inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[0.6875rem] font-semibold leading-none tabular', tone, className)}>{label}</span>
}

export function itemMetaLine(item: Item, lang: LanguageCode, t: (key: string) => string): string {
  const parts: string[] = []
  if (typeof item.amount === 'number' && item.amount > 0) {
    let amountText = formatINR(item.amount)
    if (item.category === 'subscription') amountText = `${formatINR(item.amount)} · ${cycleLabel(item.cycle, t)}`
    parts.push(amountText)
  }
  if (item.category === 'giftcard' && typeof item.balance === 'number') {
    parts[0] = formatINR(item.balance)
  }
  if (item.store) parts.push(item.store)
  else if (item.brand) parts.push(item.brand)
  if (item.expiryDate) parts.push(formatDate(item.expiryDate, lang))
  else if (item.purchaseDate) parts.push(formatDate(item.purchaseDate, lang))
  return parts.join('  ·  ')
}

export function ItemCard({
  item,
  lang,
  t,
  onOpen,
}: {
  item: Item
  lang: LanguageCode
  t: (key: string, vars?: Record<string, string | number>) => string
  onOpen: (id: string) => void
}) {
  const inactive = item.status !== 'active'
  const meta = itemMetaLine(item, lang, t)
  return (
    <button
      type="button"
      onClick={() => onOpen(item.id)}
      className="flex w-full items-center gap-3 rounded-[20px] border border-border bg-card px-3.5 py-3 text-left transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      style={{ boxShadow: 'var(--shadow-card)', opacity: inactive ? 0.66 : 1 }}
    >
      <CategoryIcon category={item.category} />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 block text-[0.90625rem] font-semibold leading-snug text-fg">{item.title}</span>
        {meta ? <span className="mt-1 line-clamp-2 block text-[0.78125rem] leading-snug text-muted">{meta}</span> : null}
      </span>
      {inactive ? <StatusPill status={item.status} t={t} /> : <DeadlinePill item={item} t={t} />}
    </button>
  )
}

export function RedFlagCard({
  flag,
  source,
  onSource,
  children,
}: {
  flag: RedFlag
  source?: string
  onSource?: () => void
  children?: React.ReactNode
}) {
  const { language, t } = useApp()
  const rule = ruleById(flag.ruleId)
  if (!rule) return null
  const title = rule.titles[language] ?? rule.titles.en
  const explanation = rule.explanations[language] ?? rule.explanations.en
  const high = flag.severity === 'high'
  return (
    <div className="rounded-[20px] border border-border bg-card p-4" style={{ boxShadow: 'var(--shadow-card)' }}>
      <div className="flex items-start justify-between gap-2">
        <h4 className="min-w-0 flex-1 text-[0.90625rem] font-bold leading-snug text-fg">{title}</h4>
        <span
          className={cn(
            'inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[0.6875rem] font-bold leading-none',
            high ? 'bg-danger-soft text-danger' : 'bg-warn-soft text-warn',
          )}
        >
          {high ? t('severity_high') : t('severity_watch')}
        </span>
      </div>
      <p className="mt-2 text-pretty text-[0.84375rem] leading-relaxed text-fg-soft">{explanation}</p>
      {flag.excerpt ? (
        <div className="mt-3 rounded-2xl bg-bg px-3.5 py-2.5">
          <p className="text-[0.6875rem] font-semibold uppercase tracking-[0.08em] text-muted">{t('from_fine_print')}</p>
          <p className="mt-1 text-[0.8125rem] leading-relaxed text-fg-soft">“{flag.excerpt}”</p>
        </div>
      ) : null}
      {source || onSource ? (
        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="min-w-0 truncate text-[0.75rem] text-muted">{source}</span>
          {onSource ? (
            <button type="button" onClick={onSource} className="shrink-0 rounded-full px-2 py-1 text-[0.78125rem] font-semibold text-accent-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
              {t('open')}
            </button>
          ) : null}
        </div>
      ) : null}
      {children}
    </div>
  )
}
