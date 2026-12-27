import { FileSpreadsheet, FileText, Image as ImageIcon, Lock, Share2, ShieldCheck } from 'lucide-react'
import { useApp } from '@/state/AppContext'
import { Card, LogoBadge, OverlayScreen, SubHeader, Wordmark } from '@/components/ui'

export function AboutSettings({ onClose }: { onClose: () => void }) {
  const { t } = useApp()

  return (
    <OverlayScreen>
      <SubHeader title={t('about_title')} onBack={onClose} />
      <div className="screen-scroll px-5 pb-10">
        <div className="flex flex-col items-center pt-2 text-center">
          <LogoBadge size={92} />
          <Wordmark className="mt-4 text-[1.875rem]" />
          <p className="mt-2 text-[0.78125rem] font-semibold text-muted">{t('about_version')}</p>
          <p className="mt-3 max-w-[300px] text-pretty text-sm leading-relaxed text-muted">{t('about_tagline')}</p>
        </div>

        <Card className="mt-6 flex items-start gap-3 p-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent-text">
            <Lock className="h-5 w-5" />
          </span>
          <p className="text-pretty text-[0.84375rem] font-medium leading-relaxed text-fg-soft">{t('about_zero_opex')}</p>
        </Card>

        <Card className="mt-3 p-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-success-soft text-success">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-[0.9375rem] font-bold text-fg">{t('about_security_title')}</h2>
              <p className="text-[0.78125rem] font-semibold text-success">{t('about_security_badge')}</p>
            </div>
          </div>
          <p className="mt-3 text-pretty text-[0.8125rem] leading-relaxed text-fg-soft">{t('about_security_body')}</p>
        </Card>

        <Card className="mt-3 p-4">
          <h2 className="text-[0.8125rem] font-bold uppercase tracking-[0.08em] text-muted">{t('about_formats_title')}</h2>
          <ul className="mt-2.5 space-y-2.5 text-[0.84375rem] text-fg-soft">
            <li className="flex items-center gap-2.5">
              <ImageIcon className="h-4 w-4 shrink-0 text-accent-text" />
              {t('about_fmt_images')}
            </li>
            <li className="flex items-center gap-2.5">
              <FileText className="h-4 w-4 shrink-0 text-accent-text" />
              {t('about_fmt_pdf')}
            </li>
            <li className="flex items-center gap-2.5">
              <FileSpreadsheet className="h-4 w-4 shrink-0 text-accent-text" />
              {t('about_fmt_sheets')}
            </li>
          </ul>
        </Card>

        <Card className="mt-3 flex items-start gap-3 p-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent-text">
            <Share2 className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[0.9375rem] font-bold text-fg">{t('about_share_title')}</h2>
            <p className="mt-1 text-pretty text-[0.8125rem] leading-relaxed text-fg-soft">{t('about_share_body')}</p>
          </div>
        </Card>

        <p className="mt-8 text-center text-[0.75rem] text-muted">{t('about_footer')}</p>
      </div>
    </OverlayScreen>
  )
}
