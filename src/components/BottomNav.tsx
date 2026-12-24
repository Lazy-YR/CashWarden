import { motion } from 'framer-motion'
import { Folder, House, Plus, Settings, Shield } from 'lucide-react'
import { cn } from '@/lib/format'
import { useApp } from '@/state/AppContext'
import { useMotionPreset } from './ui'

export type Tab = 'home' | 'vault' | 'guard' | 'settings'

export function BottomNav({ tab, onTab, onAdd, addOpen }: { tab: Tab; onTab: (tab: Tab) => void; onAdd: () => void; addOpen: boolean }) {
  const { t } = useApp()
  const { sheet, reduced } = useMotionPreset()

  const items: Array<{ tab: Tab; label: string; icon: typeof House }> = [
    { tab: 'home', label: t('nav_home'), icon: House },
    { tab: 'vault', label: t('nav_vault'), icon: Folder },
  ]
  const itemsRight: Array<{ tab: Tab; label: string; icon: typeof House }> = [
    { tab: 'guard', label: t('nav_guard'), icon: Shield },
    { tab: 'settings', label: t('nav_settings'), icon: Settings },
  ]

  const TabButton = ({ item }: { item: { tab: Tab; label: string; icon: typeof House } }) => {
    const active = tab === item.tab
    const Icon = item.icon
    return (
      <button
        type="button"
        onClick={() => onTab(item.tab)}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'relative flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-1.5 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
          active ? 'text-accent-text' : 'text-muted',
        )}
      >
        {active ? (
          <motion.span
            layoutId="nav-active-pill"
            transition={reduced ? { duration: 0 } : sheet}
            className="absolute inset-0 -z-0 rounded-full bg-accent-soft"
          />
        ) : null}
        <Icon className="relative z-10 h-[22px] w-[22px]" strokeWidth={active ? 2.3 : 2} />
        <span className="relative z-10 block max-w-full text-balance text-center text-[0.65625rem] font-semibold leading-[1.1]">{item.label}</span>
      </button>
    )
  }

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex justify-center px-4" style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}>
      <nav
        aria-label="Main navigation"
        className="pointer-events-auto flex w-full max-w-[400px] items-center gap-0.5 rounded-full border border-border bg-card px-2 py-1.5"
        style={{ boxShadow: 'var(--shadow-pill)' }}
      >
        {items.map((item) => (
          <TabButton key={item.tab} item={item} />
        ))}
        <button
          type="button"
          onClick={onAdd}
          aria-label={t('nav_add')}
          aria-expanded={addOpen}
          className="relative -mt-4 flex min-h-14 w-[64px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-full pb-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-card"
        >
          <span
            className={cn(
              'flex h-12 w-12 items-center justify-center rounded-full bg-accent text-accent-ink transition-transform active:scale-95',
              addOpen && 'scale-95',
            )}
            style={{ boxShadow: '0 10px 22px -10px rgba(20,69,47,0.7)' }}
          >
            <Plus className="h-6 w-6" strokeWidth={2.6} />
          </span>
          <span className="max-w-full text-balance text-center text-[0.65625rem] font-semibold leading-[1.1] text-fg-soft">{t('nav_add')}</span>
        </button>
        {itemsRight.map((item) => (
          <TabButton key={item.tab} item={item} />
        ))}
      </nav>
    </div>
  )
}
