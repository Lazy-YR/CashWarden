import { useEffect, useRef, useState } from 'react'
import { Bell, Fingerprint, KeyRound, Lock, RefreshCw, Trash2, Upload, UserPlus, Users } from 'lucide-react'
import { AUTO_LOCK_DEFAULT_MINUTES, AVATAR_COLORS, AVATAR_PRESETS } from '@/types'
import { cn } from '@/lib/format'
import { fileToAvatarDataUrl } from '@/lib/avatar'
import { notificationPermission } from '@/lib/notifications'
import { useApp } from '@/state/AppContext'
import { Button, Card, Field, inputCls, OverlayScreen, Segmented, Sheet, SubHeader, Toggle } from '@/components/ui'
import { ProfileAvatar } from '@/components/ProfileAvatar'
import { NewProfilePanel } from '@/screens/AuthScreens'

export function ProfileSecurity({ onClose }: { onClose: () => void }) {
  const {
    t,
    activeProfile,
    profiles,
    updateProfile,
    changePin,
    enableBiometric,
    disableBiometric,
    biometricAvailable,
    lock,
    selectProfile,
    deleteActiveProfile,
    requestReminderPermission,
    toast,
  } = useApp()

  const [name, setName] = useState(activeProfile?.name ?? '')
  const [avatarColor, setAvatarColor] = useState(activeProfile?.avatarColor ?? AVATAR_COLORS[0])
  const [avatarPreset, setAvatarPreset] = useState<string | undefined>(activeProfile?.avatarPreset)
  const [avatarImage, setAvatarImage] = useState<string | undefined>(activeProfile?.avatarImage)
  const [photoBusy, setPhotoBusy] = useState(false)
  const photoInputRef = useRef<HTMLInputElement | null>(null)
  const [savingProfile, setSavingProfile] = useState(false)
  const [pinOld, setPinOld] = useState('')
  const [pinNew, setPinNew] = useState('')
  const [pinNew2, setPinNew2] = useState('')
  const [pinError, setPinError] = useState('')
  const [pinBusy, setPinBusy] = useState(false)
  const [bioSupported, setBioSupported] = useState(false)
  const [bioBusy, setBioBusy] = useState(false)
  const [notifState, setNotifState] = useState<string>(() => notificationPermission())
  const [addOpen, setAddOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    if (activeProfile) {
      setName(activeProfile.name)
      setAvatarColor(activeProfile.avatarColor)
      setAvatarPreset(activeProfile.avatarPreset)
      setAvatarImage(activeProfile.avatarImage)
    }
  }, [activeProfile?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let alive = true
    biometricAvailable().then((ok) => {
      if (alive) setBioSupported(ok)
    })
    return () => {
      alive = false
    }
  }, [biometricAvailable])

  if (!activeProfile) return null

  const saveProfile = async () => {
    if (!name.trim()) return
    setSavingProfile(true)
    try {
      await updateProfile({ name: name.trim() })
    } catch (err) {
      console.error('[v0] Profile save failed', err)
      toast(t('process_failed'), 'error')
    } finally {
      setSavingProfile(false)
    }
  }

  const applyAvatar = async (patch: { avatarColor?: string; avatarPreset?: string; avatarImage?: string }) => {
    if (patch.avatarColor !== undefined) setAvatarColor(patch.avatarColor)
    if ('avatarPreset' in patch) setAvatarPreset(patch.avatarPreset)
    if ('avatarImage' in patch) setAvatarImage(patch.avatarImage)
    try {
      await updateProfile(patch)
    } catch (err) {
      console.error('[v0] Avatar save failed', err)
      toast(t('process_failed'), 'error')
    }
  }

  const handlePhoto = async (file: File) => {
    setPhotoBusy(true)
    try {
      const dataUrl = await fileToAvatarDataUrl(file)
      await applyAvatar({ avatarImage: dataUrl, avatarPreset: undefined })
    } catch (err) {
      console.warn('[v0] Profile photo rejected', err)
      toast(t('process_failed'), 'error')
    } finally {
      setPhotoBusy(false)
    }
  }

  const submitPin = async () => {
    setPinError('')
    if (!/^\d{4}$|^\d{6}$/.test(pinNew)) {
      setPinError(t('create_pin_sub'))
      return
    }
    if (pinNew !== pinNew2) {
      setPinError(t('pin_mismatch'))
      return
    }
    if (!pinOld) {
      setPinError(t('sec_current'))
      return
    }
    setPinBusy(true)
    try {
      const ok = await changePin(pinOld, pinNew, pinNew.length as 4 | 6)
      if (ok) {
        toast(t('setting_changed'))
        setPinOld('')
        setPinNew('')
        setPinNew2('')
      } else {
        setPinError(t('sec_wrong_current'))
      }
    } finally {
      setPinBusy(false)
    }
  }

  const toggleBio = async (next: boolean) => {
    setBioBusy(true)
    try {
      if (next) {
        const ok = await enableBiometric()
        toast(ok ? t('setting_changed') : t('sec_bio_fail'), ok ? 'default' : 'error')
      } else {
        await disableBiometric()
        toast(t('setting_changed'))
      }
    } finally {
      setBioBusy(false)
    }
  }

  const enableNotifications = async () => {
    const ok = await requestReminderPermission()
    setNotifState(notificationPermission())
    toast(ok ? t('setting_changed') : t('sec_notif_denied'), ok ? 'default' : 'error')
  }

  const handleDelete = async () => {
    setDeleting(true)
    try {
      await deleteActiveProfile()
    } catch (err) {
      console.error('[v0] Delete profile failed', err)
      toast(t('process_failed'), 'error')
      setDeleting(false)
      setDeleteOpen(false)
    }
  }

  const digits = (value: string) => value.replace(/\D/g, '').slice(0, 6)

  return (
    <OverlayScreen>
      <SubHeader title={t('sec_title')} onBack={onClose} />
      <div className="screen-scroll px-5 pb-10">
        <section>
          <h2 className="mb-2 px-1 text-[0.8125rem] font-bold text-fg-soft">{t('sec_profile')}</h2>
          <Card className="space-y-4 p-4">
            <div className="flex items-center gap-3">
              <ProfileAvatar name={name || activeProfile.name} color={avatarColor} image={avatarImage} preset={avatarPreset} size={56} />
              <div className="min-w-0 flex-1">
                <Field label={t('sec_name')}>
                  <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} maxLength={24} autoComplete="off" />
                </Field>
              </div>
            </div>

            <div>
              <p className="text-[0.8125rem] font-semibold text-fg-soft">{t('sec_photo')}</p>
              <p className="mt-0.5 text-[0.75rem] leading-snug text-muted">{t('sec_photo_local')}</p>
              <p className="mb-2 mt-3 text-[0.75rem] font-semibold text-fg-soft">{t('sec_photo_presets')}</p>
              <div className="flex flex-wrap gap-2.5" role="group" aria-label={t('sec_photo_presets')}>
                {AVATAR_PRESETS.map((preset) => {
                  const selected = avatarPreset === preset.id && !avatarImage
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => void applyAvatar({ avatarPreset: preset.id, avatarImage: undefined })}
                      aria-label={preset.label}
                      aria-pressed={selected}
                      className={cn(
                        'h-12 w-12 overflow-hidden rounded-full transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-card',
                        selected ? 'ring-2 ring-accent ring-offset-2 ring-offset-card' : 'border border-border',
                      )}
                    >
                      <img src={preset.src} alt="" className="h-full w-full object-cover" draggable={false} />
                    </button>
                  )
                })}
              </div>
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file) void handlePhoto(file)
                }}
              />
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" variant="soft" onClick={() => photoInputRef.current?.click()} disabled={photoBusy}>
                  {photoBusy ? <RefreshCw className="h-4 w-4 animate-cw-spin" /> : <Upload className="h-4 w-4" />}
                  {t('sec_photo_upload')}
                </Button>
                {avatarImage || avatarPreset ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void applyAvatar({ avatarPreset: undefined, avatarImage: undefined })}
                    disabled={photoBusy}
                  >
                    <Trash2 className="h-4 w-4" />
                    {t('sec_photo_remove')}
                  </Button>
                ) : null}
              </div>
            </div>

            <div>
              <p className="mb-2 text-[0.8125rem] font-semibold text-fg-soft">{t('sec_photo_monogram')}</p>
              <div className="flex flex-wrap gap-2.5" role="group" aria-label={t('sec_avatar')}>
                {AVATAR_COLORS.map((color, index) => {
                  const selected = !avatarImage && !avatarPreset && avatarColor === color
                  return (
                    <button
                      key={color}
                      type="button"
                      onClick={() => void applyAvatar({ avatarColor: color, avatarPreset: undefined, avatarImage: undefined })}
                      aria-label={`Colour ${index + 1}`}
                      aria-pressed={selected}
                      className={cn(
                        'flex h-9 w-9 items-center justify-center rounded-full transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-card',
                        selected ? 'ring-2 ring-accent ring-offset-2 ring-offset-card' : '',
                      )}
                      style={{ background: color }}
                    >
                      {selected ? <span className="h-2 w-2 rounded-full bg-plate" /> : null}
                    </button>
                  )
                })}
              </div>
            </div>

            <Button className="w-full" onClick={() => void saveProfile()} disabled={savingProfile || !name.trim() || name.trim() === activeProfile.name}>
              {savingProfile ? <RefreshCw className="h-4 w-4 animate-cw-spin" /> : null}
              {t('sec_save')}
            </Button>
          </Card>
        </section>

        <section className="mt-5">
          <h2 className="mb-2 px-1 text-[0.8125rem] font-bold text-fg-soft">{t('sec_profiles')}</h2>
          <Card className="divide-y divide-border py-0">
            {profiles.map((profile) => {
              const isActive = profile.id === activeProfile.id
              return (
                <div key={profile.id} className="flex items-center gap-3 px-4 py-3">
                  <ProfileAvatar name={profile.name} color={profile.avatarColor} image={profile.avatarImage} preset={profile.avatarPreset} size={40} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[0.90625rem] font-semibold text-fg">{profile.name}</span>
                    <span className="mt-0.5 block text-[0.75rem] text-muted">
                      {profile.pinLength} PIN  ·  {profile.installedPacks.length > 0 ? profile.installedPacks.join(', ').toUpperCase() : 'EN'}
                    </span>
                  </span>
                  {isActive ? (
                    <span className="inline-flex shrink-0 rounded-full bg-accent-soft px-2.5 py-1 text-[0.6875rem] font-bold text-accent-text">{t('lang_active')}</span>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        lock()
                        selectProfile(profile.id)
                      }}
                    >
                      <Users className="h-4 w-4" />
                      {t('sec_switch')}
                    </Button>
                  )}
                </div>
              )
            })}
          </Card>
          <Button variant="soft" className="mt-2.5 w-full" onClick={() => setAddOpen(true)}>
            <UserPlus className="h-4 w-4" />
            {t('sec_add_profile')}
          </Button>
        </section>

        <section className="mt-5">
          <h2 className="mb-2 px-1 text-[0.8125rem] font-bold text-fg-soft">{t('sec_pin')}</h2>
          <Card className="space-y-3 p-4">
            <div className="flex items-center gap-2 text-[0.8125rem] font-semibold text-fg-soft">
              <KeyRound className="h-4 w-4" />
              {t('sec_pin')}
            </div>
            <div className="grid grid-cols-1 gap-3 min-[390px]:grid-cols-3">
              <Field label={t('sec_current')}>
                <input
                  className={inputCls}
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  value={pinOld}
                  onChange={(e) => setPinOld(digits(e.target.value))}
                  placeholder="••••"
                />
              </Field>
              <Field label={t('sec_new')}>
                <input
                  className={inputCls}
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  value={pinNew}
                  onChange={(e) => setPinNew(digits(e.target.value))}
                  placeholder="4 / 6"
                />
              </Field>
              <Field label={t('sec_confirm_new')}>
                <input
                  className={inputCls}
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  value={pinNew2}
                  onChange={(e) => setPinNew2(digits(e.target.value))}
                  placeholder="••••"
                />
              </Field>
            </div>
            {pinError ? (
              <p className="text-[0.8125rem] font-medium text-danger" role="alert">
                {pinError}
              </p>
            ) : null}
            <Button className="w-full" onClick={() => void submitPin()} disabled={pinBusy || !pinOld || !pinNew || !pinNew2}>
              {pinBusy ? <RefreshCw className="h-4 w-4 animate-cw-spin" /> : null}
              {t('sec_update_pin')}
            </Button>
          </Card>
        </section>

        <section className="mt-5 space-y-2.5">
          <Card className="flex items-center gap-3 p-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent-text">
              <Fingerprint className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[0.875rem] font-semibold leading-snug text-fg">{t('sec_bio')}</span>
              <span className="mt-0.5 block text-[0.78125rem] leading-snug text-muted">{bioSupported || activeProfile.biometricEnabled ? t('sec_bio_sub') : t('biometric_unavailable')}</span>
            </span>
            <Toggle
              checked={activeProfile.biometricEnabled}
              onChange={(next) => void toggleBio(next)}
              label={t('sec_bio')}
              disabled={bioBusy || (!bioSupported && !activeProfile.biometricEnabled)}
            />
          </Card>

          <Card className="p-4">
            <p className="mb-2.5 text-[0.875rem] font-semibold text-fg">{t('sec_autolock')}</p>
            <Segmented
              value={String(activeProfile.autoLockMinutes ?? AUTO_LOCK_DEFAULT_MINUTES)}
              onChange={(value) => void updateProfile({ autoLockMinutes: Number(value) })}
              options={[
                { value: '1', label: t('sec_min_1') },
                { value: '5', label: t('sec_min_5') },
                { value: '15', label: t('sec_min_15') },
                { value: '0', label: t('sec_never') },
              ]}
              ariaLabel={t('sec_autolock')}
            />
          </Card>

          <Card className="flex items-center gap-3 p-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent-text">
              <Bell className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[0.875rem] font-semibold leading-snug text-fg">{t('sec_notif')}</span>
              <span className="mt-0.5 block text-[0.78125rem] leading-snug text-muted">
                {notifState === 'denied' ? t('sec_notif_denied') : notifState === 'granted' ? t('sec_notif_on') : t('sec_notif_sub')}
              </span>
            </span>
            {notifState === 'granted' ? (
              <span className="inline-flex shrink-0 rounded-full bg-success-soft px-2.5 py-1 text-[0.6875rem] font-bold text-success">{t('sec_notif_on')}</span>
            ) : (
              <Button size="sm" variant="soft" onClick={() => void enableNotifications()} disabled={notifState === 'unsupported'}>
                {t('enable')}
              </Button>
            )}
          </Card>

          <Button variant="outline" size="lg" className="w-full" onClick={lock}>
            <Lock className="h-4 w-4" />
            {t('sec_lock_now')}
          </Button>
        </section>

        <section className="mt-6">
          <Button variant="ghost" className="w-full text-danger" onClick={() => setDeleteOpen(true)}>
            <Trash2 className="h-4 w-4" />
            {t('sec_delete')}
          </Button>
        </section>
      </div>

      <Sheet
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title={t('sec_delete')}
        footer={
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" onClick={() => setDeleteOpen(false)} disabled={deleting}>
              {t('cancel')}
            </Button>
            <Button variant="danger" className="flex-1" onClick={() => void handleDelete()} disabled={deleting}>
              {deleting ? <RefreshCw className="h-4 w-4 animate-cw-spin" /> : null}
              {t('delete')}
            </Button>
          </div>
        }
      >
        <p className="pb-2 text-pretty text-sm leading-relaxed text-fg-soft">{t('sec_delete_confirm')}</p>
      </Sheet>

      {addOpen ? (
        <OverlayScreen className="z-50">
          <NewProfilePanel onBack={() => setAddOpen(false)} onCreated={() => setAddOpen(false)} />
        </OverlayScreen>
      ) : null}
    </OverlayScreen>
  )
}
