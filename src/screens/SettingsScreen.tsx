import { ChevronRight, CloudUpload, Cpu, Info, Languages, Palette, ShieldCheck } from 'lucide-react'
import { useApp } from '@/state/AppContext'
import { Card, RowDivider, SettingsRow } from '@/components/ui'
import { ProfileAvatar } from '@/components/ProfileAvatar'

export type SettingsSection = 'profile' | 'ai' | 'language' | 'backup' | 'appearance' | 'about'

export function SettingsScreen({ onOpen }: { onOpen: (section: SettingsSection) => void }) {
  const { t, activeProfile } = useApp()

  return (
    <div className="screen-scroll px-5" style={{ paddingTop: 'max(16px, env(safe-area-inset-top))', paddingBottom: '122px' }}>
      <header>
        <h1 className="text-[1.5rem] font-extrabold leading-tight tracking-tight text-fg">{t('settings_title')}</h1>
        <p className="mt-1 text-[0.8125rem] text-muted">{t('settings_sub')}</p>
      </header>

      {activeProfile ? (
        <button
          type="button"
          onClick={() => onOpen('profile')}
          className="mt-4 flex w-full items-center gap-3.5 rounded-[24px] border border-border bg-card px-4 py-4 text-left transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          style={{ boxShadow: 'var(--shadow-card)' }}
        >
          <ProfileAvatar name={activeProfile.name} color={activeProfile.avatarColor} image={activeProfile.avatarImage} preset={activeProfile.avatarPreset} size={56} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[1.0625rem] font-bold leading-snug text-fg">{activeProfile.name}</span>
            <span className="mt-0.5 block text-[0.78125rem] leading-snug text-muted">{t('set_profile_sub')}</span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-muted" />
        </button>
      ) : null}

      <div className="mt-5">
        <p className="mb-2 px-1 text-[0.75rem] font-bold uppercase tracking-[0.1em] text-muted">{t('group_preferences')}</p>
        <Card className="overflow-hidden py-0">
          <SettingsRow icon={<Palette className="h-5 w-5" />} title={t('set_appearance')} subtitle={t('set_appearance_sub')} onClick={() => onOpen('appearance')} right={<ChevronRight className="h-4 w-4 text-muted" />} />
          <RowDivider />
          <SettingsRow icon={<Languages className="h-5 w-5" />} title={t('set_language')} subtitle={t('set_language_sub')} onClick={() => onOpen('language')} right={<ChevronRight className="h-4 w-4 text-muted" />} />
          <RowDivider />
          <SettingsRow icon={<Cpu className="h-5 w-5" />} title={t('set_ai')} subtitle={t('set_ai_sub')} onClick={() => onOpen('ai')} right={<ChevronRight className="h-4 w-4 text-muted" />} />
        </Card>
      </div>

      <div className="mt-5">
        <p className="mb-2 px-1 text-[0.75rem] font-bold uppercase tracking-[0.1em] text-muted">{t('group_protection')}</p>
        <Card className="overflow-hidden py-0">
          <SettingsRow icon={<ShieldCheck className="h-5 w-5" />} title={t('set_profile')} subtitle={t('set_profile_sub')} onClick={() => onOpen('profile')} right={<ChevronRight className="h-4 w-4 text-muted" />} />
          <RowDivider />
          <SettingsRow icon={<CloudUpload className="h-5 w-5" />} title={t('set_backup')} subtitle={t('set_backup_sub')} onClick={() => onOpen('backup')} right={<ChevronRight className="h-4 w-4 text-muted" />} />
        </Card>
      </div>

      <div className="mt-5">
        <Card className="overflow-hidden py-0">
          <SettingsRow icon={<Info className="h-5 w-5" />} title={t('set_about')} subtitle={t('set_about_sub')} onClick={() => onOpen('about')} right={<ChevronRight className="h-4 w-4 text-muted" />} />
        </Card>
      </div>
    </div>
  )
}
