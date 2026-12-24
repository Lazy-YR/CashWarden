import { useState } from 'react'
import { CloudUpload, Download, HardDrive, RefreshCw } from 'lucide-react'
import type { BackupFrequency, SnapshotRow } from '@/types'
import { formatBytes, formatDateTime } from '@/lib/format'
import { saveFile } from '@/lib/capacitorBridge'
import { useApp } from '@/state/AppContext'
import { Button, Card, Field, inputCls, OverlayScreen, Sheet, SubHeader } from '@/components/ui'
import { RestoreBackupPanel } from '@/screens/AuthScreens'

function safeName(text: string): string {
  return text.replace(/[^\w\d]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28) || 'CashWarden'
}

export function BackupRecovery({ onClose }: { onClose: () => void }) {
  const {
    t,
    language,
    activeProfile,
    snapshots,
    createManualBackup,
    exportSnapshotAsBackup,
    setAutoBackupFrequency,
    runAutoBackup,
    restoreSnapshot,
    toast,
  } = useApp()

  const [passSheet, setPassSheet] = useState<{ kind: 'manual' } | { kind: 'snapshot'; id: string } | null>(null)
  const [pass1, setPass1] = useState('')
  const [pass2, setPass2] = useState('')
  const [passError, setPassError] = useState('')
  const [passBusy, setPassBusy] = useState(false)
  const [confirmSnap, setConfirmSnap] = useState<SnapshotRow | null>(null)
  const [snapBusy, setSnapBusy] = useState(false)
  const [restoreMode, setRestoreMode] = useState(false)
  const [nowBusy, setNowBusy] = useState(false)

  const backupNow = async () => {
    setNowBusy(true)
    try {
      const row = await runAutoBackup(true)
      if (row) toast(t('backup_now_done'))
      else toast(t('backup_failed'), 'error')
    } catch (err) {
      console.error('[v0] Manual snapshot failed', err)
      toast(t('backup_failed'), 'error')
    } finally {
      setNowBusy(false)
    }
  }

  if (!activeProfile) return null

  const openPass = (sheet: { kind: 'manual' } | { kind: 'snapshot'; id: string }) => {
    setPass1('')
    setPass2('')
    setPassError('')
    setPassSheet(sheet)
  }

  const submitPass = async () => {
    if (!passSheet) return
    if (pass1.length < 6) {
      setPassError(t('backup_pass_short'))
      return
    }
    if (pass1 !== pass2) {
      setPassError(t('backup_pass_mismatch'))
      return
    }
    setPassBusy(true)
    setPassError('')
    try {
      const stamp = new Date().toISOString().slice(0, 10)
      if (passSheet.kind === 'manual') {
        const archive = await createManualBackup(pass1)
        await saveFile(`CashWarden-${safeName(activeProfile.name)}-${stamp}.cwbackup`, new Blob([archive], { type: 'application/json' }))
        toast(t('backup_saved_ok'))
      } else {
        const archive = await exportSnapshotAsBackup(passSheet.id, pass1)
        if (!archive) {
          toast(t('backup_failed'), 'error')
          setPassBusy(false)
          return
        }
        await saveFile(`CashWarden-${safeName(activeProfile.name)}-copy-${stamp}.cwbackup`, new Blob([archive], { type: 'application/json' }))
        toast(t('backup_ready'))
      }
      setPassSheet(null)
    } catch (err) {
      console.error('[v0] Backup export failed', err)
      toast(t('backup_failed'), 'error')
    } finally {
      setPassBusy(false)
    }
  }

  const doRestoreSnapshot = async () => {
    if (!confirmSnap) return
    setSnapBusy(true)
    try {
      const ok = await restoreSnapshot(confirmSnap.id)
      if (ok) {
        toast(t('backup_snap_restored'))
        setConfirmSnap(null)
      } else {
        toast(t('backup_failed'), 'error')
      }
    } catch (err) {
      console.error('[v0] Snapshot restore failed', err)
      toast(t('backup_failed'), 'error')
    } finally {
      setSnapBusy(false)
    }
  }

  const snapshotName = (snap: SnapshotRow) => t('backup_snap_name', { date: formatDateTime(snap.createdAt, language) })

  return (
    <OverlayScreen>
      <SubHeader title={t('backup_title')} onBack={onClose} />
      <div className="screen-scroll px-5 pb-10">
        <Card className="p-4">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent-text">
              <HardDrive className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-[0.9375rem] font-bold leading-snug text-fg">{t('backup_manual')}</h2>
              <p className="mt-1.5 text-pretty text-[0.8125rem] leading-relaxed text-fg-soft">{t('backup_manual_body')}</p>
            </div>
          </div>
          <div className="mt-4 flex flex-col gap-2">
            <Button className="w-full" onClick={() => openPass({ kind: 'manual' })}>
              <Download className="h-4 w-4" />
              {t('backup_export')}
            </Button>
            <Button variant="outline" className="w-full" onClick={() => setRestoreMode(true)}>
              <CloudUpload className="h-4 w-4" />
              {t('backup_restore')}
            </Button>
          </div>
        </Card>

        <Card className="mt-3 p-4">
          <h2 className="text-[0.9375rem] font-bold leading-snug text-fg">{t('backup_auto')}</h2>
          <div className="mt-3">
            <Field label={t('backup_freq')} hint={t('backup_auto_hint')}>
              <select
                className={inputCls}
                value={activeProfile.autoBackup.frequency}
                onChange={(e) => void setAutoBackupFrequency(e.target.value as BackupFrequency)}
              >
                <option value="24h">{t('backup_24h')}</option>
                <option value="weekly">{t('backup_weekly')}</option>
                <option value="monthly">{t('backup_monthly')}</option>
                <option value="never">{t('backup_never')}</option>
              </select>
            </Field>
          </div>
          <Button variant="soft" className="mt-3 w-full" onClick={() => void backupNow()} disabled={nowBusy}>
            {nowBusy ? <RefreshCw className="h-4 w-4 animate-cw-spin" /> : null}
            {nowBusy ? t('backup_creating_short') : t('backup_now')}
          </Button>

          <h3 className="mt-5 text-[0.8125rem] font-bold uppercase tracking-[0.08em] text-muted">{t('backup_snapshots')}</h3>
          {snapshots.length === 0 ? (
            <p className="mt-2 rounded-2xl bg-bg px-3.5 py-3 text-[0.8125rem] text-muted">{t('backup_no_snapshots')}</p>
          ) : (
            <div className="mt-2 space-y-2.5">
              {snapshots.slice(0, 2).map((snap) => (
                <div key={snap.id} className="rounded-[18px] border border-border bg-bg px-3.5 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[0.84375rem] font-semibold leading-snug text-fg">{snapshotName(snap)}</p>
                      <p className="mt-0.5 text-[0.75rem] text-muted">{formatBytes(snap.size)}</p>
                    </div>
                    <span className="inline-flex shrink-0 rounded-full bg-accent-soft px-2.5 py-1 text-[0.6875rem] font-bold text-accent-text">AES-256-GCM</span>
                  </div>
                  <div className="mt-3 flex gap-2">
                    <Button size="sm" variant="soft" className="flex-1" onClick={() => setConfirmSnap(snap)}>
                      {t('backup_restore_snap')}
                    </Button>
                    <Button size="sm" variant="outline" className="flex-1" onClick={() => openPass({ kind: 'snapshot', id: snap.id })}>
                      <Download className="h-3.5 w-3.5" />
                      {t('backup_save_copy')}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Sheet
        open={passSheet !== null}
        onClose={() => setPassSheet(null)}
        title={t('backup_pass_title')}
        footer={
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" onClick={() => setPassSheet(null)} disabled={passBusy}>
              {t('cancel')}
            </Button>
            <Button className="flex-1" onClick={() => void submitPass()} disabled={passBusy}>
              {passBusy ? <RefreshCw className="h-4 w-4 animate-cw-spin" /> : null}
              {passSheet?.kind === 'snapshot' ? t('download') : t('backup_export')}
            </Button>
          </div>
        }
      >
        <p className="pb-3 text-pretty text-sm leading-relaxed text-fg-soft">{t('backup_pass_sub')}</p>
        <div className="space-y-3">
          <Field label={t('backup_pass')}>
            <input className={inputCls} type="password" value={pass1} onChange={(e) => setPass1(e.target.value)} autoComplete="new-password" />
          </Field>
          <Field label={t('backup_pass_confirm')}>
            <input className={inputCls} type="password" value={pass2} onChange={(e) => setPass2(e.target.value)} autoComplete="new-password" />
          </Field>
          {passError ? (
            <p className="text-[0.8125rem] font-medium text-danger" role="alert">
              {passError}
            </p>
          ) : null}
        </div>
      </Sheet>

      <Sheet
        open={confirmSnap !== null}
        onClose={() => setConfirmSnap(null)}
        title={t('backup_snap_confirm_title')}
        footer={
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" onClick={() => setConfirmSnap(null)} disabled={snapBusy}>
              {t('cancel')}
            </Button>
            <Button className="flex-1" onClick={() => void doRestoreSnapshot()} disabled={snapBusy}>
              {snapBusy ? <RefreshCw className="h-4 w-4 animate-cw-spin" /> : null}
              {t('backup_restore_snap')}
            </Button>
          </div>
        }
      >
        <p className="pb-2 text-pretty text-sm leading-relaxed text-fg-soft">
          {t('backup_snap_confirm_body', { date: confirmSnap ? formatDateTime(confirmSnap.createdAt, language) : '' })}
        </p>
      </Sheet>

      {restoreMode ? (
        <OverlayScreen className="z-50">
          <RestoreBackupPanel onBack={() => setRestoreMode(false)} />
        </OverlayScreen>
      ) : null}
    </OverlayScreen>
  )
}
