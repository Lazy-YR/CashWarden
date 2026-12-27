import { useRef, useState } from 'react'
import { Check, Download, RefreshCw, Trash2 } from 'lucide-react'
import type { LanguageCode } from '@/types'
import { cn } from '@/lib/format'
import { LANGUAGES } from '@/lib/i18n'
import { useApp } from '@/state/AppContext'
import { Button, Card, OverlayScreen, ProgressBar, SubHeader } from '@/components/ui'

export function LanguagePacks({ onClose }: { onClose: () => void }) {
  const { activeProfile, language, installPack, removePack, setLanguage, toast, t } = useApp()
  const [downloading, setDownloading] = useState<{ code: LanguageCode; progress: number } | null>(null)
  const busyRef = useRef(false)

  if (!activeProfile) return null
  const installed = activeProfile.installedPacks
  const installedCount = LANGUAGES.filter((lang) => lang.code === 'en' || installed.includes(lang.code)).length
  const missing = LANGUAGES.filter((lang) => lang.code !== 'en' && !installed.includes(lang.code))

  const download = async (code: LanguageCode) => {
    if (busyRef.current) return
    busyRef.current = true
    setDownloading({ code, progress: 0.15 })
    try {
      // Let the button show its busy state before the dictionary is written to offline storage.
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      setDownloading({ code, progress: 0.5 })
      await installPack(code)
      setDownloading({ code, progress: 1 })
      toast(t('lang_ready'))
    } catch (err) {
      console.warn('[v0] Language pack install failed', err)
      toast(t('process_failed'), 'error')
    } finally {
      busyRef.current = false
      window.setTimeout(() => setDownloading(null), 220)
    }
  }

  const downloadAll = async () => {
    if (busyRef.current || !missing.length) return
    busyRef.current = true
    try {
      for (const lang of missing) {
        setDownloading({ code: lang.code, progress: 0.4 })
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
        await installPack(lang.code)
        setDownloading({ code: lang.code, progress: 1 })
      }
      toast(t('lang_ready'))
    } catch (err) {
      console.warn('[v0] Language pack bulk install failed', err)
      toast(t('process_failed'), 'error')
    } finally {
      busyRef.current = false
      window.setTimeout(() => setDownloading(null), 220)
    }
  }

  return (
    <OverlayScreen>
      <SubHeader title={t('lang_title')} onBack={onClose} />
      <div className="screen-scroll px-5 pb-10">
        <p className="text-pretty text-[0.8125rem] leading-relaxed text-muted">{t('lang_intro')}</p>

        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[0.78125rem] font-semibold text-fg-soft">{t('lang_summary', { done: installedCount, total: LANGUAGES.length })}</p>
          {missing.length > 1 ? (
            <Button size="sm" variant="soft" onClick={() => void downloadAll()} disabled={downloading !== null}>
              <Download className="h-4 w-4" />
              {t('lang_download_all')}
            </Button>
          ) : null}
        </div>

        <div className="mt-3 space-y-2.5">
          {LANGUAGES.map((lang) => {
            const isEnglish = lang.code === 'en'
            const isInstalled = isEnglish || installed.includes(lang.code)
            const isActive = language === lang.code
            const isDownloading = downloading?.code === lang.code

            return (
              <Card
                key={lang.code}
                className={cn('p-4', isActive ? 'border-accent bg-accent-soft' : '')}
              >
                <div className="flex items-start gap-3">
                  <span
                    className={cn(
                      'flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-[1rem] font-bold',
                      isActive ? 'bg-accent text-accent-ink' : 'bg-bg text-fg-soft',
                    )}
                    aria-hidden="true"
                  >
                    {lang.code.toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <h2 className="text-[0.9375rem] font-bold text-fg">{lang.native}</h2>
                      {!isEnglish ? <span className="text-[0.75rem] text-muted">{lang.name}</span> : null}
                    </div>
                    <p className="mt-0.5 text-[0.75rem] text-muted">
                      {isEnglish ? t('lang_installed') : `${lang.sizeLabel}${isInstalled ? `  ·  ${t('lang_installed')}` : ''}`}
                    </p>

                    {isDownloading ? (
                      <div className="mt-2.5">
                        <p className="mb-1.5 flex items-center gap-1.5 text-[0.78125rem] font-semibold text-accent-text">
                          <RefreshCw className="h-3.5 w-3.5 animate-cw-spin" />
                          {t('lang_installing')}
                        </p>
                        <ProgressBar value={downloading?.progress ?? 0} />
                      </div>
                    ) : null}
                  </div>
                  {isActive ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-[0.6875rem] font-bold text-accent-ink">
                      <Check className="h-3 w-3" strokeWidth={3} />
                      {t('lang_active')}
                    </span>
                  ) : null}
                </div>

                {!isDownloading ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {!isInstalled ? (
                      <Button size="sm" variant="soft" onClick={() => download(lang.code)} disabled={downloading !== null}>
                        <Download className="h-4 w-4" />
                        {t('lang_download')}
                      </Button>
                    ) : null}
                    {isInstalled && !isActive ? (
                      <Button
                        size="sm"
                        onClick={async () => {
                          await setLanguage(lang.code)
                        }}
                      >
                        {t('lang_use')}
                      </Button>
                    ) : null}
                    {!isEnglish && isInstalled ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={downloading !== null}
                        onClick={async () => {
                          await removePack(lang.code)
                          toast(t('lang_removed'))
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                        {t('lang_remove')}
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </Card>
            )
          })}
        </div>
      </div>
    </OverlayScreen>
  )
}
