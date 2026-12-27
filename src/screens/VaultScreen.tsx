import { useMemo, useState } from 'react'
import { FileSpreadsheet, FileText, Flag, FolderLock, Image as ImageIcon, Plus, Search } from 'lucide-react'
import type { DocKind, DocMeta, LanguageCode } from '@/types'
import { cn, formatBytes, formatDate } from '@/lib/format'
import { useApp } from '@/state/AppContext'
import { Button, Card, Chip, EmptyState, IconButton } from '@/components/ui'

type VaultFilter = 'all' | DocKind

function DocIcon({ kind }: { kind: DocKind }) {
  if (kind === 'image') {
    return (
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent-text">
        <ImageIcon className="h-5 w-5" />
      </span>
    )
  }
  if (kind === 'pdf') {
    return (
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-danger-soft text-danger">
        <FileText className="h-5 w-5" />
      </span>
    )
  }
  if (kind === 'sheet') {
    return (
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-success-soft text-success">
        <FileSpreadsheet className="h-5 w-5" />
      </span>
    )
  }
  return (
    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-bg text-muted">
      <FileText className="h-5 w-5" />
    </span>
  )
}

export function VaultScreen({
  onOpenDoc,
  onOpenSearch,
  onAdd,
}: {
  onOpenDoc: (id: string) => void
  onOpenSearch: () => void
  onAdd: () => void
}) {
  const { data, t, language } = useApp()
  const [filter, setFilter] = useState<VaultFilter>('all')

  const counts = useMemo(() => {
    const base: Record<VaultFilter, number> = { all: data.docs.length, image: 0, pdf: 0, sheet: 0, other: 0 }
    for (const doc of data.docs) base[doc.kind] += 1
    return base
  }, [data.docs])

  const docs = useMemo(() => (filter === 'all' ? data.docs : data.docs.filter((d) => d.kind === filter)), [data.docs, filter])
  const itemsById = useMemo(() => new Map(data.items.map((i) => [i.id, i])), [data.items])

  const filters: Array<{ value: VaultFilter; label: string; count: number }> = [
    { value: 'all', label: t('cat_all'), count: counts.all },
    { value: 'image', label: t('vault_filter_images'), count: counts.image },
    { value: 'pdf', label: t('vault_filter_pdfs'), count: counts.pdf },
    { value: 'sheet', label: t('vault_filter_sheets'), count: counts.sheet },
  ]

  return (
    <div className="screen-scroll px-5" style={{ paddingTop: 'max(16px, env(safe-area-inset-top))', paddingBottom: '122px' }}>
      <header className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[1.5rem] font-extrabold leading-tight tracking-tight text-fg">{t('vault_title')}</h1>
          <p className="mt-1 text-pretty text-[0.8125rem] leading-snug text-muted">{t('vault_sub')}</p>
        </div>
        <IconButton label={t('vault_add')} onClick={onAdd} className="bg-accent hover:bg-accent">
          <Plus className="h-5 w-5 text-accent-ink" strokeWidth={2.4} />
        </IconButton>
      </header>

      <button
        type="button"
        onClick={onOpenSearch}
        className="mt-4 flex min-h-12 w-full items-center gap-2.5 rounded-full border border-border bg-card px-4 text-left text-[0.875rem] text-muted transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        style={{ boxShadow: 'var(--shadow-card)' }}
      >
        <Search className="h-4 w-4 shrink-0" />
        <span className="text-pretty py-2 leading-snug">{t('search_ph')}</span>
      </button>

      <div className="-mx-5 mt-4 flex gap-2 overflow-x-auto px-5 pb-1" role="group" aria-label={t('vault_title')}>
        {filters.map((f) => (
          <Chip key={f.value} active={filter === f.value} count={f.count} onClick={() => setFilter(f.value)}>
            {f.label}
          </Chip>
        ))}
      </div>

      {data.docs.length === 0 ? (
        <EmptyState
          icon={<FolderLock className="h-7 w-7" />}
          title={t('vault_empty_title')}
          body={t('vault_empty_body')}
          action={
            <Button size="lg" className="w-full" onClick={onAdd}>
              <Plus className="h-5 w-5" />
              {t('vault_add')}
            </Button>
          }
        />
      ) : docs.length === 0 ? (
        <Card className="mt-4 px-4 py-5 text-center">
          <p className="text-[0.875rem] font-semibold text-fg">{t('nothing_here')}</p>
        </Card>
      ) : (
        <div className="mt-2 space-y-2.5">
          {docs.map((doc) => (
            <DocRow
              key={doc.id}
              doc={doc}
              language={language}
              linkedTitle={doc.linkedItemId ? itemsById.get(doc.linkedItemId)?.title : undefined}
              onOpen={() => onOpenDoc(doc.id)}
              t={t}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function DocRow({
  doc,
  language,
  linkedTitle,
  onOpen,
  t,
}: {
  doc: DocMeta
  language: LanguageCode
  linkedTitle?: string
  onOpen: () => void
  t: (key: string, vars?: Record<string, string | number>) => string
}) {
  const flagCount = doc.linkedItemId ? 0 : (doc.redFlags?.length ?? 0)
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'flex w-full items-center gap-3 rounded-[20px] border border-border bg-card px-3.5 py-3 text-left transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
      )}
      style={{ boxShadow: 'var(--shadow-card)' }}
    >
      <DocIcon kind={doc.kind} />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 block text-[0.90625rem] font-semibold leading-snug text-fg">{doc.name}</span>
        <span className="mt-1 block text-[0.78125rem] leading-snug text-muted">
          {formatBytes(doc.size)}  ·  {formatDate(doc.createdAt.slice(0, 10), language)}
        </span>
        {linkedTitle ? (
          <span className="mt-1 block truncate text-[0.75rem] font-medium text-accent-text">{t('linked_to', { title: linkedTitle })}</span>
        ) : null}
      </span>
      {flagCount > 0 ? (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-warn-soft px-2 py-1 text-[0.6875rem] font-bold text-warn">
          <Flag className="h-3 w-3" />
          {flagCount}
        </span>
      ) : null}
    </button>
  )
}
