import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, CloudUpload, Fingerprint, Lock, RefreshCw, ShieldCheck, UserPlus, Users } from 'lucide-react'
import { AVATAR_COLORS, type LanguageCode } from '@/types'
import { cn } from '@/lib/format'
import { decryptBackupArchive } from '@/lib/crypto'
import { LANGUAGES, translate } from '@/lib/i18n'
import { useApp } from '@/state/AppContext'
import { PinDots, PinPad } from '@/components/PinPad'
import { ProfileAvatar } from '@/components/ProfileAvatar'
import { Button, Card, Field, IconButton, inputCls, LogoBadge, Segmented, Toggle, Wordmark } from '@/components/ui'

function ColorSwatches({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2.5" role="group">
      {AVATAR_COLORS.map((color, index) => (
        <button
          key={color}
          type="button"
          onClick={() => onChange(color)}
          aria-label={`Colour ${index + 1}`}
          aria-pressed={value === color}
          className={cn(
            'flex h-10 w-10 items-center justify-center rounded-full transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg',
            value === color ? 'ring-2 ring-accent ring-offset-2 ring-offset-bg' : '',
          )}
          style={{ background: color }}
        >
          {value === color ? <span className="h-2.5 w-2.5 rounded-full bg-plate" /> : null}
        </button>
      ))}
    </div>
  )
}

function useBiometricSupport(): boolean {
  const { biometricAvailable } = useApp()
  const [supported, setSupported] = useState(false)
  useEffect(() => {
    let alive = true
    biometricAvailable().then((ok) => {
      if (alive) setSupported(ok)
    })
    return () => {
      alive = false
    }
  }, [biometricAvailable])
  return supported
}

/* ------------------------------------------------------------------ */
/* First launch onboarding                                             */
/* ------------------------------------------------------------------ */

export function OnboardingScreen() {
  const { createProfile } = useApp()
  const [step, setStep] = useState<1 | 2>(1)
  const [language, setLanguage] = useState<LanguageCode>('en')
  const [name, setName] = useState('')
  const [avatarColor, setAvatarColor] = useState(AVATAR_COLORS[0])
  const [pinLength, setPinLength] = useState<4 | 6>(4)
  const [stage, setStage] = useState<'create' | 'confirm'>('create')
  const [pin, setPin] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [shakeKey, setShakeKey] = useState(0)
  const [bio, setBio] = useState(false)
  const [busy, setBusy] = useState(false)
  const bioSupported = useBiometricSupport()
  const t = useCallback((key: string, vars?: Record<string, string | number>) => translate(language, key, vars), [language])

  // Mirror the frame as soon as Urdu is picked on the language step
  useEffect(() => {
    document.documentElement.lang = language
    document.documentElement.dir = language === 'ur' ? 'rtl' : 'ltr'
  }, [language])

  const finish = async (pinValue: string) => {
    setBusy(true)
    setError('')
    try {
      await createProfile({
        name: name.trim() || 'Home',
        pin: pinValue,
        pinLength,
        avatarColor,
        language,
        enableBiometric: bio && bioSupported,
      })
    } catch (err) {
      console.error('[v0] Profile creation failed', err)
      setError(t('process_failed'))
      setStage('create')
      setPin('')
      setConfirm('')
      setBusy(false)
    }
  }

  const handleDigit = (digit: string) => {
    if (busy) return
    setError('')
    if (stage === 'create') {
      if (pin.length >= pinLength) return
      const next = pin + digit
      setPin(next)
      if (next.length === pinLength) setStage('confirm')
    } else {
      if (confirm.length >= pinLength) return
      const next = confirm + digit
      setConfirm(next)
      if (next.length === pinLength) {
        if (next === pin) {
          void finish(next)
        } else {
          setError(t('pin_mismatch'))
          setShakeKey((k) => k + 1)
          setConfirm('')
        }
      }
    }
  }

  const handleBackspace = () => {
    if (busy) return
    if (stage === 'create') {
      setPin((p) => p.slice(0, -1))
    } else if (confirm.length === 0) {
      setStage('create')
      setPin((p) => p.slice(0, -1))
    } else {
      setConfirm((c) => c.slice(0, -1))
    }
  }

  const changePinLength = (value: 4 | 6) => {
    setPinLength(value)
    setPin('')
    setConfirm('')
    setStage('create')
    setError('')
  }

  if (step === 1) {
    return (
      <div className="screen-scroll flex flex-col px-5" style={{ paddingTop: 'max(20px, env(safe-area-inset-top))', paddingBottom: 'max(20px, env(safe-area-inset-bottom))' }}>
        <div className="flex flex-col items-center text-center">
          <LogoBadge size={74} />
          <Wordmark className="mt-3 text-[1.875rem]" />
          <p className="mt-2 max-w-[300px] text-pretty text-sm leading-relaxed text-muted">{t('tagline')}</p>
        </div>

        <div className="mt-6">
          <h1 className="text-balance text-[1.375rem] font-extrabold leading-tight tracking-tight text-fg">{t('setup_welcome')}</h1>
          <p className="mt-1.5 text-pretty text-sm leading-relaxed text-muted">{t('setup_welcome_sub')}</p>
        </div>

        <div className="mt-4 space-y-4">
          <div>
            <p className="mb-2 text-[0.8125rem] font-semibold text-fg-soft">{t('language')}</p>
            <div className="grid grid-cols-2 gap-2">
              {LANGUAGES.map((lang) => {
                const active = language === lang.code
                return (
                  <button
                    key={lang.code}
                    type="button"
                    onClick={() => setLanguage(lang.code)}
                    aria-pressed={active}
                    className={cn(
                      'flex min-h-12 items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-left transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                      active ? 'border-accent bg-accent-soft' : 'border-border bg-card',
                    )}
                  >
                    <span className={cn('text-[0.875rem] font-semibold leading-tight', active ? 'text-accent-text' : 'text-fg')}>{lang.native}</span>
                    {active ? <span className="h-2 w-2 shrink-0 rounded-full bg-accent" /> : null}
                  </button>
                )
              })}
            </div>
          </div>

          <Field label={t('profile_name')}>
            <input
              className={inputCls}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('profile_name_ph')}
              maxLength={24}
              autoComplete="off"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && name.trim()) setStep(2)
              }}
            />
          </Field>

          <div>
            <p className="mb-2 text-[0.8125rem] font-semibold text-fg-soft">{t('avatar_color')}</p>
            <ColorSwatches value={avatarColor} onChange={setAvatarColor} />
          </div>
        </div>

        <div className="mt-auto pt-6">
          <Button size="lg" className="w-full" disabled={!name.trim()} onClick={() => setStep(2)}>
            {t('continue')}
          </Button>
          <p className="mt-4 flex items-center justify-center gap-1.5 text-center text-xs leading-snug text-muted">
            <Lock className="h-3.5 w-3.5 shrink-0" />
            {t('offline_badge')}
          </p>
        </div>
      </div>
    )
  }

  const activeLength = stage === 'create' ? pin.length : confirm.length

  return (
    <div className="screen-scroll flex flex-col px-5" style={{ paddingTop: 'max(12px, env(safe-area-inset-top))', paddingBottom: 'max(24px, env(safe-area-inset-bottom))' }}>
      <div className="-ml-2">
        <IconButton label={t('back')} onClick={() => setStep(1)} disabled={busy}>
          <ChevronLeft className="h-5 w-5" />
        </IconButton>
      </div>
      <div className="flex flex-col items-center text-center">
        <LogoBadge size={62} />
        <h1 className="mt-4 text-balance text-[1.3125rem] font-extrabold leading-tight tracking-tight text-fg">{t('create_pin_title')}</h1>
        <p className="mt-2 max-w-[310px] text-pretty text-sm leading-relaxed text-muted">{t('create_pin_sub')}</p>
      </div>

      <div className="mx-auto mt-5 w-full max-w-[300px]">
        <Segmented
          value={String(pinLength)}
          onChange={(v) => changePinLength(v === '6' ? 6 : 4)}
          options={[
            { value: '4', label: t('pin_4') },
            { value: '6', label: t('pin_6') },
          ]}
          ariaLabel={t('create_pin_title')}
        />
      </div>

      <div className="mt-6 text-center">
        <p className="text-[0.8125rem] font-semibold text-fg-soft">{stage === 'create' ? t('pin_new') : t('pin_confirm')}</p>
        <div className="mt-2">
          <PinDots length={pinLength} filled={activeLength} errorKey={shakeKey} label={stage === 'create' ? t('pin_new') : t('pin_confirm')} />
        </div>
        <p className="mt-1 min-h-5 text-[0.8125rem] font-medium text-danger" role="alert">
          {error}
        </p>
      </div>

      <div className="mt-3">
        <PinPad onDigit={handleDigit} onBackspace={handleBackspace} disabled={busy} />
      </div>

      <Card className="mt-5 flex items-center gap-3 px-4 py-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent-text">
          <Fingerprint className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[0.875rem] font-semibold leading-snug text-fg">{t('biometric_toggle')}</span>
          {!bioSupported ? <span className="mt-0.5 block text-[0.75rem] leading-snug text-muted">{t('biometric_unavailable')}</span> : null}
        </span>
        <Toggle checked={bio && bioSupported} onChange={setBio} label={t('biometric_toggle')} disabled={!bioSupported} />
      </Card>

      {busy ? (
        <p className="mt-4 flex items-center justify-center gap-2 text-sm text-muted">
          <RefreshCw className="h-4 w-4 animate-cw-spin" />
          {t('unlocking')}
        </p>
      ) : null}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Lock screen with multi-profile selector                             */
/* ------------------------------------------------------------------ */

type LockMode = 'pin' | 'new' | 'restore'
type LockStage = 'profiles' | 'pin'

export function LockScreen() {
  const {
    profiles,
    selectedProfile,
    selectProfile,
    unlock,
    unlockWithBiometric,
    biometricAvailable,
    t,
  } = useApp()
  const [mode, setMode] = useState<LockMode>('pin')
  const [stage, setStage] = useState<LockStage>('profiles')
  const [pin, setPin] = useState('')
  const [errorText, setErrorText] = useState('')
  const [shakeKey, setShakeKey] = useState(0)
  const [busy, setBusy] = useState(false)
  const bioSupported = useBiometricSupport()

  const chooseProfile = (id: string) => {
    selectProfile(id)
    setPin('')
    setErrorText('')
    setShakeKey(0)
    setStage('pin')
  }

  const backToProfiles = () => {
    setMode('pin')
    setStage('profiles')
    setPin('')
    setErrorText('')
    setShakeKey(0)
    setBusy(false)
  }

  const submitPin = async (pinValue: string) => {
    setBusy(true)
    setErrorText('')
    const ok = await unlock(pinValue)
    if (!ok) {
      setErrorText(t('pin_wrong'))
      setShakeKey((k) => k + 1)
      setPin('')
      try {
        navigator.vibrate?.(40)
      } catch {
        // ignore
      }
    }
    setBusy(false)
  }

  const handleDigit = (digit: string) => {
    if (busy || !selectedProfile) return
    setErrorText('')
    const next = pin + digit
    setPin(next)
    if (next.length === selectedProfile.pinLength) {
      void submitPin(next)
    }
  }

  const handleBackspace = () => {
    if (busy) return
    setPin((p) => p.slice(0, -1))
  }

  const handleBiometric = async () => {
    if (busy) return
    setErrorText('')
    setBusy(true)
    const ok = await unlockWithBiometric()
    if (!ok) {
      setErrorText(t('pin_wrong'))
      setShakeKey((k) => k + 1)
    }
    setBusy(false)
  }

  if (mode === 'new') {
    return <NewProfilePanel onBack={backToProfiles} />
  }
  if (mode === 'restore') {
    return <RestoreBackupPanel onBack={backToProfiles} />
  }

  if (stage === 'profiles') {
    return (
      <div className="screen-scroll flex flex-col px-5" style={{ paddingTop: 'max(24px, env(safe-area-inset-top))', paddingBottom: 'max(20px, env(safe-area-inset-bottom))' }}>
        <div className="flex flex-col items-center pt-2 text-center">
          <LogoBadge size={68} />
          <Wordmark className="mt-3 text-[1.75rem]" />
          <p className="mt-2 max-w-[300px] text-pretty text-sm leading-relaxed text-muted">{t('tagline')}</p>
        </div>

        <div className="mt-6">
          <h1 className="px-1 text-[0.75rem] font-bold uppercase tracking-[0.12em] text-muted">{t('choose_profile')}</h1>
          <p className="mt-1 px-1 text-pretty text-[0.8125rem] leading-snug text-muted">{t('choose_profile_sub')}</p>
        </div>

        <nav className="mt-3 space-y-2" aria-label={t('choose_profile')}>
          {profiles.map((profile) => (
            <button
              key={profile.id}
              type="button"
              onClick={() => chooseProfile(profile.id)}
              className="flex min-h-[64px] w-full items-center gap-3 rounded-[22px] border border-border bg-card px-4 py-3 text-left transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              style={{ boxShadow: 'var(--shadow-card)' }}
            >
              <ProfileAvatar name={profile.name} color={profile.avatarColor} image={profile.avatarImage} preset={profile.avatarPreset} size={44} />
              <span className="min-w-0 flex-1">
                <span className="block break-words text-[0.96875rem] font-bold leading-snug text-fg">{profile.name}</span>
                <span className="mt-0.5 block text-[0.75rem] text-muted">{profile.pinLength === 6 ? t('pin_6') : t('pin_4')}</span>
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-muted" />
            </button>
          ))}
        </nav>

        <div className="mt-4 flex flex-col gap-2">
          <Button variant="soft" className="w-full" onClick={() => setMode('new')}>
            <UserPlus className="h-4 w-4" />
            {t('new_profile')}
          </Button>
          <Button variant="outline" size="sm" className="w-full" onClick={() => setMode('restore')}>
            <CloudUpload className="h-4 w-4" />
            {t('restore_backup')}
          </Button>
        </div>

        <p className="mt-auto flex items-center justify-center gap-1.5 pt-6 text-center text-xs leading-snug text-muted">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
          {t('offline_badge')}
        </p>
      </div>
    )
  }

  const profile = selectedProfile

  return (
    <div className="screen-scroll flex flex-col px-5" style={{ paddingTop: 'max(12px, env(safe-area-inset-top))', paddingBottom: 'max(20px, env(safe-area-inset-bottom))' }}>
      <header className="flex items-center gap-1">
        <IconButton label={t('choose_profile')} onClick={backToProfiles} disabled={busy}>
          <ChevronLeft className="h-5 w-5" />
        </IconButton>
        <Wordmark className="text-[1.25rem]" />
      </header>

      {profile ? (
        <div className="mt-3 flex flex-1 flex-col">
          <div className="flex flex-col items-center text-center">
            <ProfileAvatar name={profile.name} color={profile.avatarColor} image={profile.avatarImage} preset={profile.avatarPreset} size={72} />
            <h1 className="mt-3 break-words text-[1.25rem] font-extrabold leading-tight tracking-tight text-fg">{profile.name}</h1>
            <p className="mt-1 text-[0.84375rem] font-medium text-muted">{t('pin_enter')}</p>
            <div className="mt-3">
              <PinDots length={profile.pinLength} filled={pin.length} errorKey={shakeKey} label={t('pin_enter')} />
            </div>
            <p className="mt-1 min-h-5 text-center text-[0.8125rem] font-medium text-danger" role="alert">
              {errorText}
            </p>
          </div>

          <div className="mt-2">
            <PinPad
              onDigit={handleDigit}
              onBackspace={handleBackspace}
              showBiometric={profile.biometricEnabled && bioSupported}
              onBiometric={handleBiometric}
              disabled={busy}
            />
          </div>

          {busy ? (
            <p className="mt-3 flex items-center justify-center gap-2 text-sm text-muted">
              <RefreshCw className="h-4 w-4 animate-cw-spin" />
              {t('unlocking')}
            </p>
          ) : null}

          <Button variant="ghost" size="sm" className="mx-auto mt-3" onClick={backToProfiles} disabled={busy}>
            <Users className="h-4 w-4" />
            {t('choose_profile')}
          </Button>
        </div>
      ) : null}

      <p className="mt-4 flex items-center justify-center gap-1.5 text-center text-xs leading-snug text-muted">
        <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
        {t('offline_badge')}
      </p>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* New profile from lock screen (or settings)                          */
/* ------------------------------------------------------------------ */

export function NewProfilePanel({ onBack, onCreated }: { onBack?: () => void; onCreated?: () => void }) {
  const { createProfile, t, language, toast, profiles } = useApp()
  const [name, setName] = useState('')
  const [avatarColor, setAvatarColor] = useState(AVATAR_COLORS[profiles.length % AVATAR_COLORS.length])
  const [pinLength, setPinLength] = useState<4 | 6>(4)
  const [stage, setStage] = useState<'create' | 'confirm'>('create')
  const [pin, setPin] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [shakeKey, setShakeKey] = useState(0)
  const [bio, setBio] = useState(false)
  const [busy, setBusy] = useState(false)
  const bioSupported = useBiometricSupport()

  const finish = async (pinValue: string) => {
    setBusy(true)
    setError('')
    try {
      await createProfile({
        name: name.trim() || 'Home',
        pin: pinValue,
        pinLength,
        avatarColor,
        language,
        enableBiometric: bio && bioSupported,
      })
      onCreated?.()
    } catch (err) {
      console.error('[v0] Profile creation failed', err)
      setError(t('process_failed'))
      setStage('create')
      setPin('')
      setConfirm('')
      setBusy(false)
    }
  }

  const handleDigit = (digit: string) => {
    if (busy) return
    setError('')
    if (stage === 'create') {
      if (pin.length >= pinLength) return
      const next = pin + digit
      setPin(next)
      if (next.length === pinLength) setStage('confirm')
    } else {
      if (confirm.length >= pinLength) return
      const next = confirm + digit
      setConfirm(next)
      if (next.length === pinLength) {
        if (next === pin) {
          void finish(next)
        } else {
          setError(t('pin_mismatch'))
          setShakeKey((k) => k + 1)
          setConfirm('')
        }
      }
    }
  }

  const handleBackspace = () => {
    if (busy) return
    if (stage === 'create') setPin((p) => p.slice(0, -1))
    else if (confirm.length === 0) {
      setStage('create')
      setPin((p) => p.slice(0, -1))
    } else setConfirm((c) => c.slice(0, -1))
  }

  return (
    <div className="screen-scroll flex flex-col px-5" style={{ paddingTop: 'max(12px, env(safe-area-inset-top))', paddingBottom: 'max(24px, env(safe-area-inset-bottom))' }}>
      <div className="-ml-2">
        {onBack ? (
          <IconButton label={t('back')} onClick={onBack} disabled={busy}>
            <ChevronLeft className="h-5 w-5" />
          </IconButton>
        ) : null}
      </div>
      <div className="mt-1">
        <h1 className="text-[1.375rem] font-extrabold tracking-tight text-fg">{t('sec_add_title')}</h1>
        <p className="mt-1.5 text-pretty text-sm leading-relaxed text-muted">{t('sec_add_sub')}</p>
      </div>

      <div className="mt-5 space-y-4">
        <Field label={t('profile_name')}>
          <input
            className={inputCls}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('profile_name_ph')}
            maxLength={24}
            autoComplete="off"
          />
        </Field>
        <div>
          <p className="mb-2 text-[0.8125rem] font-semibold text-fg-soft">{t('avatar_color')}</p>
          <ColorSwatches value={avatarColor} onChange={setAvatarColor} />
        </div>
      </div>

      <div className="mx-auto mt-5 w-full max-w-[300px]">
        <Segmented
          value={String(pinLength)}
          onChange={(v) => {
            const value: 4 | 6 = v === '6' ? 6 : 4
            setPinLength(value)
            setPin('')
            setConfirm('')
            setStage('create')
            setError('')
          }}
          options={[
            { value: '4', label: t('pin_4') },
            { value: '6', label: t('pin_6') },
          ]}
        />
      </div>

      <div className="mt-4 text-center">
        <p className="text-[0.8125rem] font-semibold text-fg-soft">{stage === 'create' ? t('pin_new') : t('pin_confirm')}</p>
        <div className="mt-2">
          <PinDots length={pinLength} filled={stage === 'create' ? pin.length : confirm.length} errorKey={shakeKey} />
        </div>
        <p className="mt-1 min-h-5 text-[0.8125rem] font-medium text-danger" role="alert">
          {error}
        </p>
      </div>

      <div className="mt-2">
        <PinPad onDigit={handleDigit} onBackspace={handleBackspace} disabled={busy} />
      </div>

      <Card className="mt-4 flex items-center gap-3 px-4 py-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent-text">
          <Fingerprint className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[0.875rem] font-semibold leading-snug text-fg">{t('biometric_toggle')}</span>
          {!bioSupported ? <span className="mt-0.5 block text-[0.75rem] leading-snug text-muted">{t('biometric_unavailable')}</span> : null}
        </span>
        <Toggle checked={bio && bioSupported} onChange={setBio} label={t('biometric_toggle')} disabled={!bioSupported} />
      </Card>

      {busy ? (
        <p className="mt-4 flex items-center justify-center gap-2 text-sm text-muted">
          <RefreshCw className="h-4 w-4 animate-cw-spin" />
          {t('unlocking')}
        </p>
      ) : null}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Restore backup flow (also reused inside Settings > Backup)          */
/* ------------------------------------------------------------------ */

export function RestoreBackupPanel({ onBack, onRestored }: { onBack?: () => void; onRestored?: () => void }) {
  const { restoreBackupFromArchive, t } = useApp()
  const [step, setStep] = useState<'file' | 'pin'>('file')
  const [fileName, setFileName] = useState('')
  const [archiveText, setArchiveText] = useState('')
  const [passphrase, setPassphrase] = useState('')
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)
  const [pinLength, setPinLength] = useState<4 | 6>(4)
  const [stage, setStage] = useState<'create' | 'confirm'>('create')
  const [pin, setPin] = useState('')
  const [confirm, setConfirm] = useState('')
  const [shakeKey, setShakeKey] = useState(0)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement | null>(null)

  const handleFile = async (file: File | undefined) => {
    if (!file) return
    setError('')
    try {
      const text = await file.text()
      setArchiveText(text)
      setFileName(file.name)
    } catch {
      setError(t('backup_failed'))
    }
  }

  const validatePassphrase = async () => {
    if (!archiveText || passphrase.length < 6) return
    setChecking(true)
    setError('')
    try {
      await decryptBackupArchive(passphrase, archiveText)
      setStep('pin')
    } catch {
      setError(t('backup_wrong'))
    } finally {
      setChecking(false)
    }
  }

  const finishRestore = async (pinValue: string) => {
    setBusy(true)
    setError('')
    const result = await restoreBackupFromArchive(archiveText, passphrase, pinValue, pinLength)
    if (result.ok) {
      onRestored?.()
      return
    }
    setError(result.error === 'wrong' ? t('backup_wrong') : t('backup_failed'))
    setConfirm('')
    setStage('create')
    setBusy(false)
  }

  const handleDigit = (digit: string) => {
    if (busy) return
    setError('')
    if (stage === 'create') {
      if (pin.length >= pinLength) return
      const next = pin + digit
      setPin(next)
      if (next.length === pinLength) setStage('confirm')
    } else {
      if (confirm.length >= pinLength) return
      const next = confirm + digit
      setConfirm(next)
      if (next.length === pinLength) {
        if (next === pin) void finishRestore(next)
        else {
          setError(t('pin_mismatch'))
          setShakeKey((k) => k + 1)
          setConfirm('')
        }
      }
    }
  }

  const handleBackspace = () => {
    if (busy) return
    if (stage === 'create') setPin((p) => p.slice(0, -1))
    else if (confirm.length === 0) {
      setStage('create')
      setPin((p) => p.slice(0, -1))
    } else setConfirm((c) => c.slice(0, -1))
  }

  return (
    <div className="screen-scroll flex flex-col px-5" style={{ paddingTop: 'max(12px, env(safe-area-inset-top))', paddingBottom: 'max(24px, env(safe-area-inset-bottom))' }}>
      <div className="-ml-2">
        {onBack ? (
          <IconButton label={t('back')} onClick={() => (step === 'pin' ? setStep('file') : onBack())} disabled={busy}>
            <ChevronLeft className="h-5 w-5" />
          </IconButton>
        ) : null}
      </div>

      {step === 'file' ? (
        <>
          <div className="flex flex-col items-center pt-1 text-center">
            <LogoBadge size={64} />
            <h1 className="mt-4 text-[1.3125rem] font-extrabold tracking-tight text-fg">{t('backup_restore_title')}</h1>
            <p className="mt-2 max-w-[310px] text-pretty text-sm leading-relaxed text-muted">{t('backup_restore_sub')}</p>
          </div>

          <input
            ref={fileRef}
            type="file"
            accept=".cwbackup,.json,.txt,application/json,text/plain"
            className="sr-only"
            onChange={(e) => handleFile(e.target.files?.[0])}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="mt-6 flex w-full items-center gap-3 rounded-[22px] border border-dashed border-accent bg-accent-soft px-4 py-4 text-left transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-card text-accent-text">
              <CloudUpload className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[0.90625rem] font-semibold text-fg">{fileName || t('restore_backup')}</span>
              <span className="mt-0.5 block text-[0.78125rem] text-muted">{t('restore_backup')} (.cwbackup)</span>
            </span>
          </button>

          <div className="mt-5">
            <Field label={t('backup_pass')}>
              <input
                className={inputCls}
                type="password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                autoComplete="off"
                disabled={checking}
              />
            </Field>
          </div>

          <p className="mt-3 min-h-5 text-[0.8125rem] font-medium text-danger" role="alert">
            {error}
          </p>

          <Button
            size="lg"
            className="mt-3 w-full"
            disabled={!archiveText || passphrase.length < 6 || checking}
            onClick={() => void validatePassphrase()}
          >
            {checking ? (
              <>
                <RefreshCw className="h-4 w-4 animate-cw-spin" />
                {t('loading')}
              </>
            ) : (
              t('backup_unlock')
            )}
          </Button>
        </>
      ) : (
        <>
          <div className="flex flex-col items-center pt-1 text-center">
            <LogoBadge size={56} />
            <h1 className="mt-4 text-balance text-[1.25rem] font-extrabold tracking-tight text-fg">{t('backup_pin_title')}</h1>
            <p className="mt-2 max-w-[310px] text-pretty text-sm leading-relaxed text-muted">{t('backup_newpin')}</p>
          </div>

          <div className="mx-auto mt-5 w-full max-w-[300px]">
            <Segmented
              value={String(pinLength)}
              onChange={(v) => {
                const value: 4 | 6 = v === '6' ? 6 : 4
                setPinLength(value)
                setPin('')
                setConfirm('')
                setStage('create')
                setError('')
              }}
              options={[
                { value: '4', label: t('pin_4') },
                { value: '6', label: t('pin_6') },
              ]}
            />
          </div>

          <div className="mt-4 text-center">
            <p className="text-[0.8125rem] font-semibold text-fg-soft">{stage === 'create' ? t('pin_new') : t('pin_confirm')}</p>
            <div className="mt-2">
              <PinDots length={pinLength} filled={stage === 'create' ? pin.length : confirm.length} errorKey={shakeKey} />
            </div>
            <p className="mt-1 min-h-5 text-[0.8125rem] font-medium text-danger" role="alert">
              {error}
            </p>
          </div>

          <div className="mt-2">
            <PinPad onDigit={handleDigit} onBackspace={handleBackspace} disabled={busy} />
          </div>
          {busy ? (
            <p className="mt-4 flex items-center justify-center gap-2 text-sm text-muted">
              <RefreshCw className="h-4 w-4 animate-cw-spin" />
              {t('unlocking')}
            </p>
          ) : null}
        </>
      )}
    </div>
  )
}
