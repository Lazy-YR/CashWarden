import { useMemo, useState, type ReactNode } from 'react'
import { ArrowLeftRight, FileText, Flag, Search, X } from 'lucide-react'
import type { Category, RedFlag, Transaction } from '@/types'
import { formatDate, formatINR } from '@/lib/format'
import { ruleById } from '@/lib/redFlags'
import { useApp } from '@/state/AppContext'
import { Chip, EmptyState, OverlayScreen, SubHeader, inputCls } from '@/components/ui'
import { CategoryIcon } from '@/components/ItemCard'

type SearchFilter = 'all' | 'warranty' | 'subscription' | 'giftcard' | 'return' | 'docs' | 'flags' | 'tx'

interface FlagHit {
  flag: RedFlag
  source: string
  type: 'item' | 'doc'
  id: string
}

interface TxHit {
  tx: Transaction
}

function Highlighted({ text, query }: { text: string; query: string }) {
  const q = query.trim()
  if (!q) return <>{text}</>
  const lower = text.toLowerCase()
  const qLower = q.toLowerCase()
  const parts: ReactNode[] = []
  let start = 0
  let index = lower.indexOf(qLower, start)
  let key = 0
  while (index !== -1 && key < 24) {
    if (index > start) parts.push(text.slice(start, index))
    parts.push(
      <mark key={key} className="rounded bg-warn-soft px-0.5 font-semibold text-fg">
        {text.slice(index, index + q.length)}
      </mark>,
    )
    start = index + q.length
    index = lower.indexOf(qLower, start)
    key++
  }
  if (start < text.length) parts.push(text.slice(start))
  return <>{parts}</>
}

function snippet(text: string, query: string, span = 130): string | null {
  const q = query.trim().toLowerCase()
  if (!q) return null
  const lower = text.toLowerCase()
  const index = lower.indexOf(q)
  if (index === -1) return null
  const start = Math.max(0, index - 44)
  const end = Math.min(text.length, index + q.length + span - 44)
  return `${start > 0 ? '…' : ''}${text.slice(start, end).replace(/\s+/g, ' ').trim()}${end < text.length ? '…' : ''}`
}

function GroupHeader({ label, count }: { label: string; count: number }) {
  return (
    <div className="mb-1.5 flex items-baseline justify-between px-0.5">
      <h2 className="text-[0.75rem] font-bold uppercase tracking-[0.1em] text-muted">{label}</h2>
      <span className="tabular text-[0.75rem] font-semibold text-muted">{count}</span>
    </div>
  )
}

function ResultRow({
  icon,
  title,
  subtitle,
  meta,
  onClick,
}: {
  icon: ReactNode
  title: ReactNode
  subtitle?: ReactNode
  meta?: ReactNode
  onClick?: () => void
}) {
  const inner = (
    <>
      <span className="shrink-0">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 block text-[0.875rem] font-semibold leading-snug text-fg">{title}</span>
        {subtitle ? <span className="mt-0.5 line-clamp-2 block text-[0.78125rem] leading-snug text-muted">{subtitle}</span> : null}
      </span>
      {meta ? <span className="shrink-0 text-right">{meta}</span> : null}
    </>
  )
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="flex w-full items-start gap-3 rounded-[18px] border border-border bg-card px-3.5 py-3 text-left transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        {inner}
      </button>
    )
  }
  return <div className="flex w-full items-start gap-3 rounded-[18px] border border-border bg-card px-3.5 py-3">{inner}</div>
}

export function SearchOverlay({
  onClose,
  onOpenItem,
  onOpenDoc,
}: {
  onClose: () => void
  onOpenItem: (id: string) => void
  onOpenDoc: (id: string) => void
}) {
  const { data, t, language } = useApp()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<SearchFilter>('all')
  const q = query.trim().toLowerCase()

  const flagAll = useMemo<FlagHit[]>(() => {
    const rows: FlagHit[] = []
    for (const item of data.items) for (const flag of item.redFlags ?? []) rows.push({ flag, source: item.title, type: 'item', id: item.id })
    for (const doc of data.docs) {
      if (doc.linkedItemId) continue
      for (const flag of doc.redFlags ?? []) rows.push({ flag, source: doc.name, type: 'doc', id: doc.id })
    }
    return rows
  }, [data.items, data.docs])

  const flagMatchesQuery = (flag: RedFlag): boolean => {
    if (!q) return true
    const rule = ruleById(flag.ruleId)
    const corpus = [
      rule?.titles[language] ?? rule?.titles.en ?? '',
      rule?.explanations[language] ?? rule?.explanations.en ?? '',
      flag.excerpt,
      flag.ruleId,
    ]
      .join(' ')
      .toLowerCase()
    return corpus.includes(q)
  }

  const itemHits = useMemo(() => {
    if (!q) return []
    if (filter !== 'all' && !['warranty', 'subscription', 'giftcard', 'return'].includes(filter)) return []
    return data.items.filter((item) => {
      if (filter !== 'all' && item.category !== (filter as Category)) return false
      const categoryText = t(`cat_${item.category}`)
      const corpus = [
        item.title,
        item.brand,
        item.store,
        item.notes,
        item.serial,
        item.model,
        item.code,
        categoryText,
        item.ocrText,
        item.amount !== undefined ? String(item.amount) : '',
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return corpus.includes(q)
    })
  }, [data.items, q, filter, t])

  const docHits = useMemo(() => {
    if (!q) return []
    if (filter !== 'all' && filter !== 'docs') return []
    return data.docs.filter((doc) => {
      const corpus = [doc.name, doc.text, doc.source].filter(Boolean).join(' ').toLowerCase()
      return corpus.includes(q)
    })
  }, [data.docs, q, filter])

  const flagHits = useMemo(() => {
    if (filter !== 'all' && filter !== 'flags') return []
    if (!q) return flagAll
    return flagAll.filter((hit) => flagMatchesQuery(hit.flag) || hit.source.toLowerCase().includes(q))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flagAll, q, filter, language])

  const txHits = useMemo<TxHit[]>(() => {
    if (!q) return []
    if (filter !== 'all' && filter !== 'tx') return []
    return data.transactions
      .filter((tx) => {
        const corpus = [tx.merchant, tx.sourceName, formatINR(tx.amount), String(tx.amount), tx.type, formatDate(tx.date, language)].filter(Boolean).join(' ').toLowerCase()
        return corpus.includes(q)
      })
      .map((tx) => ({ tx }))
  }, [data.transactions, q, filter, language])

  const totalResults = itemHits.length + docHits.length + flagHits.length + txHits.length
  const activeCounts = useMemo(() => {
    const counts: Record<SearchFilter, number> = { all: 0, warranty: 0, subscription: 0, giftcard: 0, return: 0, docs: 0, flags: 0, tx: 0 }
    if (!q) return counts
    for (const item of data.items) {
      const corpus = [item.title, item.brand, item.store, item.notes, item.serial, item.model, item.code, t(`cat_${item.category}`), item.ocrText, item.amount !== undefined ? String(item.amount) : '']
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      if (!corpus.includes(q)) continue
      counts.all++
      if (item.category in counts) counts[item.category as SearchFilter]++
    }
    counts.docs = data.docs.filter((d) => [d.name, d.text, d.source].filter(Boolean).join(' ').toLowerCase().includes(q)).length
    counts.flags = flagAll.filter((hit) => flagMatchesQuery(hit.flag) || hit.source.toLowerCase().includes(q)).length
    counts.tx = data.transactions.filter((tx) => [tx.merchant, tx.sourceName, formatINR(tx.amount), String(tx.amount), tx.type, formatDate(tx.date, language)].filter(Boolean).join(' ').toLowerCase().includes(q)).length
    return counts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, q, flagAll, language, t])

  const filters: Array<{ value: SearchFilter; label: string }> = [
    { value: 'all', label: t('cat_all') },
    { value: 'warranty', label: t('cat_warranty') },
    { value: 'subscription', label: t('cat_subscription') },
    { value: 'giftcard', label: t('cat_giftcard') },
    { value: 'return', label: t('cat_return') },
    { value: 'docs', label: t('cat_documents') },
    { value: 'flags', label: t('filter_flags') },
    { value: 'tx', label: t('filter_tx') },
  ]

  return (
    <OverlayScreen>
      <SubHeader title={t('search_title')} onBack={onClose} />
      <div className="px-5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            autoFocus
            className={`${inputCls} min-h-12 rounded-full pl-11 pr-11`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('search_ph')}
            aria-label={t('search_title')}
            autoComplete="off"
            spellCheck={false}
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label={t('close')}
              className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      </div>

      {q ? (
        <div className="-mx-0 mt-3 flex gap-2 overflow-x-auto px-5 pb-1" role="group" aria-label={t('search_title')}>
          {filters.map((f) => (
            <Chip key={f.value} active={filter === f.value} count={activeCounts[f.value]} onClick={() => setFilter(f.value)}>
              {f.label}
            </Chip>
          ))}
        </div>
      ) : null}

      <div className="screen-scroll px-5 pb-8 pt-3">
        {!q ? (
          <EmptyState icon={<Search className="h-7 w-7" />} title={t('search_empty_title')} body={t('search_empty_body')} />
        ) : totalResults === 0 ? (
          <EmptyState icon={<Search className="h-7 w-7" />} title={t('search_no_results', { q: query.trim() })} body={t('search_empty_body')} />
        ) : (
          <>
            <p className="mb-3 text-[0.78125rem] font-semibold text-muted">{t('search_results', { n: totalResults })}</p>

            {itemHits.length > 0 ? (
              <section className="mb-5">
                <GroupHeader label={t('grp_items')} count={itemHits.length} />
                <div className="space-y-2">
                  {itemHits.map((item) => {
                    const noteSnippet = snippet([item.title, item.notes, item.ocrText].filter(Boolean).join('\n'), q)
                    return (
                      <ResultRow
                        key={item.id}
                        icon={<CategoryIcon category={item.category} size="sm" />}
                        title={<Highlighted text={item.title} query={q} />}
                        subtitle={
                          noteSnippet ? (
                            <Highlighted text={noteSnippet} query={q} />
                          ) : (
                            [t(`cat_${item.category}`), item.store, item.brand].filter(Boolean).join('  ·  ')
                          )
                        }
                        meta={item.expiryDate ? <span className="text-[0.71875rem] font-semibold text-muted">{formatDate(item.expiryDate, language)}</span> : null}
                        onClick={() => onOpenItem(item.id)}
                      />
                    )
                  })}
                </div>
              </section>
            ) : null}

            {docHits.length > 0 ? (
              <section className="mb-5">
                <GroupHeader label={t('grp_docs')} count={docHits.length} />
                <div className="space-y-2">
                  {docHits.map((doc) => {
                    const textSnippet = doc.text ? snippet(doc.text, q) : null
                    return (
                      <ResultRow
                        key={doc.id}
                        icon={
                          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent-soft text-accent-text">
                            <FileText className="h-4 w-4" />
                          </span>
                        }
                        title={<Highlighted text={doc.name} query={q} />}
                        subtitle={
                          textSnippet ? (
                            <Highlighted text={textSnippet} query={q} />
                          ) : (
                            formatDate(doc.createdAt.slice(0, 10), language)
                          )
                        }
                        onClick={() => onOpenDoc(doc.id)}
                      />
                    )
                  })}
                </div>
              </section>
            ) : null}

            {flagHits.length > 0 ? (
              <section className="mb-5">
                <GroupHeader label={t('grp_flags')} count={flagHits.length} />
                <div className="space-y-2">
                  {flagHits.map((hit, index) => {
                    const rule = ruleById(hit.flag.ruleId)
                    if (!rule) return null
                    const title = rule.titles[language] ?? rule.titles.en
                    const explanation = rule.explanations[language] ?? rule.explanations.en
                    return (
                      <ResultRow
                        key={`${hit.type}-${hit.id}-${hit.flag.ruleId}-${index}`}
                        icon={
                          <span className={`flex h-8 w-8 items-center justify-center rounded-xl ${hit.flag.severity === 'high' ? 'bg-danger-soft text-danger' : 'bg-warn-soft text-warn'}`}>
                            <Flag className="h-4 w-4" />
                          </span>
                        }
                        title={<Highlighted text={title} query={q} />}
                        subtitle={<Highlighted text={hit.flag.excerpt || explanation} query={q} />}
                        meta={<span className="text-[0.71875rem] font-semibold text-muted">{hit.source}</span>}
                        onClick={() => (hit.type === 'item' ? onOpenItem(hit.id) : onOpenDoc(hit.id))}
                      />
                    )
                  })}
                </div>
              </section>
            ) : null}

            {txHits.length > 0 ? (
              <section className="mb-5">
                <GroupHeader label={t('grp_tx')} count={txHits.length} />
                <div className="space-y-2">
                  {txHits.map(({ tx }) => (
                    <ResultRow
                      key={tx.id}
                      icon={
                        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent-soft text-accent-text">
                          <ArrowLeftRight className="h-4 w-4" />
                        </span>
                      }
                      title={<Highlighted text={tx.merchant} query={q} />}
                      subtitle={
                        <>
                          <Highlighted text={formatDate(tx.date, language)} query={q} />  ·  {tx.type === 'credit' ? t('tx_credit') : t('tx_debit')}
                          {tx.sourceName ? <>  ·  <Highlighted text={tx.sourceName} query={q} /></> : null}
                        </>
                      }
                      meta={<span className="tabular text-[0.8125rem] font-bold text-fg">{formatINR(tx.amount)}</span>}
                      onClick={tx.sourceDocId ? () => onOpenDoc(tx.sourceDocId as string) : undefined}
                    />
                  ))}
                </div>
              </section>
            ) : null}
          </>
        )}
      </div>
    </OverlayScreen>
  )
}
