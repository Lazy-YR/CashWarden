import { Check } from 'lucide-react'
import type { Accent, MotionSetting, TextSize, ThemeMode } from '@/types'
import { cn } from '@/lib/format'
import { useApp } from '@/state/AppContext'
import { Card, OverlayScreen, Segmented, SubHeader, Wordmark } from '@/components/ui'

const ACCENTS: Array<{ value: Accent; color: string; highlight: string }> = [
  { value: 'forest', color: '#14452F', highlight: '#C8A24A' },
  { value: 'terracotta', color: '#A84A24', highlight: '#D9975B' },
  { value: 'indigo', color: '#2B3F6B', highlight: '#C9A35A' },
  { value: 'marigold', color: '#A06407', highlight: '#E3B341' },
  { value: 'slate', color: '#3B403D', highlight: '#B9B4A6' },
]

function ChoiceRow({
  title,
  subtitle,
  selected,
  onClick,
}: {
  title: string
  subtitle?: string
  selected: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-3 rounded-[18px] border px-4 py-3 text-left transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
        selected ? 'border-accent bg-accent-soft' : 'border-border bg-card',
      )}
    >
      <span className="min-w-0 flex-1">
        <span className={cn('block break-words text-[0.90625rem] font-semibold leading-snug', selected ? 'text-accent-text' : 'text-fg')}>{title}</span>
        {subtitle ? <span className="mt-0.5 block break-words text-[0.78125rem] leading-snug text-muted">{subtitle}</span> : null}
      </span>
      <span
        className={cn(
          'flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition',
          selected ? 'border-accent bg-accent text-accent-ink' : 'border-border bg-transparent',
        )}
      >
        {selected ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : null}
      </span>
    </button>
  )
}

export function AppearanceSettings({ onClose }: { onClose: () => void }) {
  const { appearance, updateAppearance, t } = useApp()
  const stackAccents = appearance.textSize === 'xlarge'

  const textSizes: Array<{ value: TextSize; label: string }> = [
    { value: 'compact', label: t('size_compact') },
    { value: 'standard', label: t('size_standard') },
    { value: 'large', label: t('size_large') },
    { value: 'xlarge', label: t('size_xlarge') },
  ]
  const motions: Array<{ value: MotionSetting; label: string; sub: string }> = [
    { value: 'playful', label: t('motion_playful'), sub: t('motion_playful_sub') },
    { value: 'subtle', label: t('motion_subtle'), sub: t('motion_subtle_sub') },
    { value: 'reduced', label: t('motion_reduced'), sub: t('motion_reduced_sub') },
  ]

  return (
    <OverlayScreen>
      <SubHeader title={t('app_title')} onBack={onClose} />
      <div className="screen-scroll px-5 pb-10">
        <section>
          <h2 className="mb-2 px-1 text-[0.8125rem] font-bold text-fg-soft">{t('app_theme')}</h2>
          <Segmented
            value={appearance.theme}
            onChange={(value) => void updateAppearance({ theme: value as ThemeMode })}
            options={[
              { value: 'light', label: t('app_light') },
              { value: 'dark', label: t('app_dark') },
              { value: 'system', label: t('app_system') },
            ]}
            ariaLabel={t('app_theme')}
          />
        </section>

        <section className="mt-6">
          <h2 className="mb-2 px-1 text-[0.8125rem] font-bold text-fg-soft">{t('app_accent')}</h2>
          <div className="grid grid-cols-2 gap-2">
            {ACCENTS.map((accent) => {
              const selected = appearance.accent === accent.value
              return (
                <button
                  key={accent.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => void updateAppearance({ accent: accent.value })}
                  className={cn(
                    'flex min-h-[60px] min-w-0 gap-2.5 rounded-[18px] border px-3 py-2.5 text-left transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                    stackAccents ? 'flex-col items-start gap-2' : 'items-center',
                    selected ? 'border-accent bg-accent-soft' : 'border-border bg-card',
                  )}
                >
                  <span
                    className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                    style={{ background: accent.color }}
                    aria-hidden="true"
                  >
                    <span className="absolute bottom-1 right-1 h-2.5 w-2.5 rounded-full" style={{ background: accent.highlight }} />
                    {selected ? <Check className="h-4 w-4 text-plate" strokeWidth={3} /> : null}
                  </span>
                  <span className={cn('min-w-0 break-words text-[0.8125rem] font-semibold leading-snug', selected ? 'text-accent-text' : 'text-fg')}>
                    {t(`accent_${accent.value}`)}
                  </span>
                </button>
              )
            })}
          </div>
        </section>

        <section className="mt-6" role="radiogroup" aria-label={t('app_text')}>
          <h2 className="mb-2 px-1 text-[0.8125rem] font-bold text-fg-soft">{t('app_text')}</h2>
          <div className="space-y-2">
            {textSizes.map((size) => (
              <ChoiceRow key={size.value} title={size.label} selected={appearance.textSize === size.value} onClick={() => void updateAppearance({ textSize: size.value })} />
            ))}
          </div>
          <Card className="mt-3 px-4 py-4">
            <Wordmark className="text-[1.375rem]" />
            <p className="mt-2 text-pretty text-[0.875rem] leading-relaxed text-fg-soft">{t('app_text_preview')}</p>
            <p className="mt-1.5 text-[0.78125rem] text-muted">{t('saved_total')}: ₹0</p>
          </Card>
        </section>

        <section className="mt-6" role="radiogroup" aria-label={t('app_motion')}>
          <h2 className="mb-2 px-1 text-[0.8125rem] font-bold text-fg-soft">{t('app_motion')}</h2>
          <div className="space-y-2">
            {motions.map((motion) => (
              <ChoiceRow key={motion.value} title={motion.label} subtitle={motion.sub} selected={appearance.motion === motion.value} onClick={() => void updateAppearance({ motion: motion.value })} />
            ))}
          </div>
        </section>
      </div>
    </OverlayScreen>
  )
}
