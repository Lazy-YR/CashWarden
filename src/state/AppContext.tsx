import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  AUTO_LOCK_DEFAULT_MINUTES,
  AVATAR_COLORS,
  DEFAULT_AI,
  DEFAULT_APPEARANCE,
  EMPTY_DATA,
  type AISettings,
  type Appearance,
  type BackupFrequency,
  type BiometricRow,
  type DocKind,
  type DocMeta,
  type GuardAlert,
  type Item,
  type LanguageCode,
  type ProfileData,
  type ProfileRow,
  type RedFlag,
  type SavingEvent,
  type SnapshotRow,
  type Transaction,
} from '@/types'
import { db, clearProfileTables, type EncRow } from '@/lib/db'
import {
  KDF_ITERATIONS,
  b64ToBytes,
  bufToB64,
  createBiometricWrap,
  createPinCheck,
  decryptBackupArchive,
  decryptBytes,
  decryptJson,
  deriveKEK,
  encryptBackupArchive,
  encryptBytes,
  encryptJson,
  generateVaultKey,
  randomBytes,
  randomId,
  unwrapVaultKey,
  unwrapWithDeviceKey,
  verifyPinCheck,
  wrapVaultKey,
} from '@/lib/crypto'
import { detectAlerts } from '@/lib/alerts'
import { packDictionary, packSizeBytes, registerPack, translate, unregisterPack } from '@/lib/i18n'
import { NativeBiometric } from '@capgo/capacitor-native-biometric'
import { isNativePlatform } from '@/lib/capacitorBridge'
import { fireBrowserReminders, requestNotificationPermission, scheduleNativeBackgroundBackup, scheduleNativeReminders } from '@/lib/notifications'

const SELECTED_KEY = 'cw-selected-profile'

export interface ToastMessage {
  id: string
  message: string
  tone: 'default' | 'error'
}

interface SnapshotPayload {
  version: 1
  takenAt: string
  data: ProfileData
  files: Array<{ id: string; iv: string; dataB64: string }>
  appearance: Appearance
  language: LanguageCode
  installedPacks: LanguageCode[]
}

interface BackupPayload {
  version: 1
  exportedAt: string
  profile: {
    name: string
    avatarColor: string
    avatarPreset?: string
    avatarImage?: string
    appearance: Appearance
    language: LanguageCode
    installedPacks: LanguageCode[]
    autoLockMinutes: number
    autoBackupFrequency: BackupFrequency
  }
  data: ProfileData
  files: Array<{ id: string; bytesB64: string }>
}

export interface AddDocumentInput {
  file: Blob
  name: string
  mime?: string
  kind: DocKind
  linkedItemId?: string
  text?: string
  redFlags?: RedFlag[]
  source?: string
  pages?: number
}

export interface CreateProfileInput {
  name: string
  pin: string
  pinLength: 4 | 6
  avatarColor: string
  avatarPreset?: string
  avatarImage?: string
  language: LanguageCode
  appearance?: Appearance
  enableBiometric?: boolean
}

interface AppContextValue {
  ready: boolean
  profiles: ProfileRow[]
  selectedProfile: ProfileRow | null
  activeProfile: ProfileRow | null
  unlocked: boolean
  vaultKey: CryptoKey | null
  data: ProfileData
  snapshots: SnapshotRow[]
  appearance: Appearance
  isDark: boolean
  language: LanguageCode
  t: (key: string, vars?: Record<string, string | number>) => string
  toasts: ToastMessage[]
  toast: (message: string, tone?: 'default' | 'error') => void
  selectProfile: (id: string) => void
  createProfile: (input: CreateProfileInput) => Promise<void>
  unlock: (pin: string) => Promise<boolean>
  biometricAvailable: () => Promise<boolean>
  unlockWithBiometric: () => Promise<boolean>
  lock: () => void
  deleteActiveProfile: () => Promise<void>
  updateProfile: (patch: Partial<Pick<ProfileRow, 'name' | 'avatarColor' | 'avatarPreset' | 'avatarImage' | 'language' | 'autoLockMinutes' | 'appearance'>>) => Promise<void>
  updateAppearance: (patch: Partial<Appearance>) => Promise<void>
  setLanguage: (code: LanguageCode) => Promise<void>
  installPack: (code: LanguageCode) => Promise<void>
  removePack: (code: LanguageCode) => Promise<void>
  changePin: (oldPin: string, newPin: string, pinLength: 4 | 6) => Promise<boolean>
  enableBiometric: () => Promise<boolean>
  disableBiometric: () => Promise<void>
  requestReminderPermission: () => Promise<boolean>
  saveItem: (item: Omit<Item, 'createdAt' | 'updatedAt'> & Partial<Pick<Item, 'createdAt' | 'updatedAt'>>) => Promise<Item>
  deleteItem: (id: string) => Promise<void>
  addDocument: (input: AddDocumentInput) => Promise<DocMeta>
  updateDocument: (id: string, patch: Partial<DocMeta>) => Promise<void>
  deleteDocument: (id: string) => Promise<void>
  getDocumentBytes: (id: string) => Promise<ArrayBuffer>
  importTransactions: (txs: Transaction[]) => Promise<{ added: number; alerts: GuardAlert[] }>
  resolveAlert: (id: string, savedAmount: number) => Promise<void>
  ignoreAlert: (id: string) => Promise<void>
  addSaving: (event: Omit<SavingEvent, 'id' | 'date'>) => Promise<void>
  saveAISettings: (ai: AISettings) => Promise<void>
  createManualBackup: (passphrase: string) => Promise<string>
  restoreBackupFromArchive: (archiveText: string, passphrase: string, newPin: string, pinLength: 4 | 6) => Promise<{ ok: boolean; error?: 'wrong' | 'failed' }>
  setAutoBackupFrequency: (frequency: BackupFrequency) => Promise<void>
  runAutoBackup: (force?: boolean) => Promise<SnapshotRow | null>
  restoreSnapshot: (id: string) => Promise<boolean>
  exportSnapshotAsBackup: (id: string, passphrase: string) => Promise<string | null>
  clearSnapshots: () => Promise<void>
}

const AppContext = createContext<AppContextValue | null>(null)

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used inside AppProvider')
  return ctx
}

function makeProfileRow(args: {
  name: string
  pinLength: 4 | 6
  avatarColor: string
  avatarPreset?: string
  avatarImage?: string
  language: LanguageCode
  appearance: Appearance
  pinSalt: string
  pinCheck: string
  wrappedKey: { cipher: string; iv: string }
  installedPacks: LanguageCode[]
  autoLockMinutes: number
  autoBackupFrequency: BackupFrequency
}): ProfileRow {
  return {
    id: randomId(),
    name: args.name.trim() || 'Home',
    avatarColor: args.avatarColor,
    avatarPreset: args.avatarPreset,
    avatarImage: args.avatarImage,
    createdAt: new Date().toISOString(),
    pinLength: args.pinLength,
    kdfIterations: KDF_ITERATIONS,
    pinSalt: args.pinSalt,
    pinCheck: args.pinCheck,
    wrappedKey: args.wrappedKey,
    appearance: args.appearance,
    language: args.language,
    autoLockMinutes: args.autoLockMinutes,
    autoBackup: { frequency: args.autoBackupFrequency },
    biometricEnabled: false,
    installedPacks: args.installedPacks,
  }
}

function uniquePacks(packs: LanguageCode[]): LanguageCode[] {
  return Array.from(new Set(packs)).filter((c) => c !== 'en')
}

/** Writes a pack dictionary into offline IndexedDB storage and makes it active in memory. */
async function storePack(code: LanguageCode): Promise<void> {
  if (code === 'en') return
  const dict = packDictionary(code)
  await db.packs.put({ code, dict, size: packSizeBytes(code), installedAt: new Date().toISOString() })
  registerPack(code, dict)
}

/** Loads an installed pack from IndexedDB, repairing older profiles that predate pack storage. */
async function primePack(code: LanguageCode): Promise<void> {
  if (code === 'en') return
  const bundled = packDictionary(code)
  const existing = await db.packs.get(code)
  const merged = existing?.dict ? { ...existing.dict, ...bundled } : bundled
  const changed = !existing?.dict || Object.keys(merged).length > Object.keys(existing.dict).length
  if (changed) {
    await db.packs.put({ code, dict: merged, size: packSizeBytes(code), installedAt: existing?.installedAt ?? new Date().toISOString() })
  }
  registerPack(code, merged)
}

async function decryptRows<T>(key: CryptoKey, rows: EncRow[]): Promise<T[]> {
  const results: T[] = []
  for (const row of rows) {
    try {
      results.push(await decryptJson<T>(key, row.enc))
    } catch {
      console.warn('[v0] Skipping unreadable encrypted record', row.id)
    }
  }
  return results
}

async function platformAuthenticatorAvailable(): Promise<boolean> {
  if (isNativePlatform()) {
    try {
      const result = await NativeBiometric.isAvailable()
      return Boolean(result?.isAvailable)
    } catch {
      return false
    }
  }
  try {
    const pk = window.PublicKeyCredential as typeof PublicKeyCredential | undefined
    if (!pk || typeof pk.isUserVerifyingPlatformAuthenticatorAvailable !== 'function') return false
    return await pk.isUserVerifyingPlatformAuthenticatorAvailable()
  } catch {
    return false
  }
}

async function loadProfileData(profileId: string, key: CryptoKey): Promise<ProfileData> {
  const [itemRows, docRows, txRows, alertRows, savingRows, secretRow] = await Promise.all([
    db.items.where('profileId').equals(profileId).toArray(),
    db.docs.where('profileId').equals(profileId).toArray(),
    db.txs.where('profileId').equals(profileId).toArray(),
    db.alerts.where('profileId').equals(profileId).toArray(),
    db.savings.where('profileId').equals(profileId).toArray(),
    db.secrets.get(profileId),
  ])
  const [items, docs, transactions, alerts, savings] = await Promise.all([
    decryptRows<Item>(key, itemRows),
    decryptRows<DocMeta>(key, docRows),
    decryptRows<Transaction>(key, txRows),
    decryptRows<GuardAlert>(key, alertRows),
    decryptRows<SavingEvent>(key, savingRows),
  ])
  let ai: AISettings = { ...DEFAULT_AI }
  if (secretRow) {
    try {
      const secret = await decryptJson<{ ai?: AISettings }>(key, secretRow.enc)
      if (secret.ai) ai = { ...DEFAULT_AI, ...secret.ai }
    } catch {
      // ignore unreadable secrets row
    }
  }
  docs.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return { items, docs, transactions, alerts, savings, ai }
}

async function writeAllTables(profileId: string, key: CryptoKey, data: ProfileData): Promise<void> {
  for (const table of [db.items, db.docs, db.txs, db.alerts, db.savings]) {
    await table.where('profileId').equals(profileId).delete()
  }
  const writes: Array<Promise<unknown>> = []
  data.items.forEach((item) => writes.push(encryptJson(key, item).then((enc) => db.items.put({ id: item.id, profileId, enc }))))
  data.docs.forEach((doc) => writes.push(encryptJson(key, doc).then((enc) => db.docs.put({ id: doc.id, profileId, enc }))))
  data.transactions.forEach((tx) => writes.push(encryptJson(key, tx).then((enc) => db.txs.put({ id: tx.id, profileId, enc }))))
  data.alerts.forEach((a) => writes.push(encryptJson(key, a).then((enc) => db.alerts.put({ id: a.id, profileId, enc }))))
  data.savings.forEach((s) => writes.push(encryptJson(key, s).then((enc) => db.savings.put({ id: s.id, profileId, enc }))))
  writes.push(encryptJson(key, { ai: data.ai }).then((enc) => db.secrets.put({ profileId, enc })))
  await Promise.all(writes)
}

function txKey(tx: Transaction): string {
  return `${tx.date}|${tx.merchant.trim().toLowerCase()}|${tx.amount.toFixed(2)}|${tx.type}`
}

interface DecryptedSnapshot {
  payload: SnapshotPayload
  files: Array<{ id: string; plain: ArrayBuffer; iv: string }>
}

/**
 * IndexedDB rows are keyed by record id, so a restored backup must not reuse ids
 * that belong to the profile it was exported from. This rewrites every id and
 * keeps document, item and transaction references pointing at the new ids.
 */
function remapRestoredPayload(payload: BackupPayload): BackupPayload {
  const docIds = new Map<string, string>()
  const itemIds = new Map<string, string>()
  const txIds = new Map<string, string>()
  const alertIds = new Map<string, string>()
  const savingIds = new Map<string, string>()
  const remap = (map: Map<string, string>, id: string | undefined): string | undefined => {
    if (!id) return undefined
    let next = map.get(id)
    if (!next) {
      next = randomId()
      map.set(id, next)
    }
    return next
  }

  for (const doc of payload.data.docs ?? []) remap(docIds, doc.id)
  for (const item of payload.data.items ?? []) remap(itemIds, item.id)

  const docs = (payload.data.docs ?? []).map((doc) => ({
    ...doc,
    id: docIds.get(doc.id)!,
    linkedItemId: doc.linkedItemId ? itemIds.get(doc.linkedItemId) : undefined,
  }))
  const items = (payload.data.items ?? []).map((item) => ({
    ...item,
    id: itemIds.get(item.id)!,
    documentIds: (item.documentIds ?? []).map((id) => docIds.get(id)).filter((id): id is string => Boolean(id)),
  }))
  const transactions = (payload.data.transactions ?? []).map((tx) => ({
    ...tx,
    id: remap(txIds, tx.id)!,
    sourceDocId: tx.sourceDocId ? docIds.get(tx.sourceDocId) : undefined,
  }))
  const alerts = (payload.data.alerts ?? []).map((alert) => ({ ...alert, id: remap(alertIds, alert.id)! }))
  const savings = (payload.data.savings ?? []).map((saving) => ({ ...saving, id: remap(savingIds, saving.id)! }))
  const files = (payload.files ?? [])
    .map((file) => ({ id: docIds.get(file.id), bytesB64: file.bytesB64 }))
    .filter((file): file is { id: string; bytesB64: string } => Boolean(file.id))

  return {
    ...payload,
    data: { ...payload.data, docs, items, transactions, alerts, savings },
    files,
  }
}

function readShareParams(): { text: string; title?: string } | null {
  try {
    const parsed = new URL(window.location.href)
    const text = parsed.searchParams.get('text') ?? ''
    const title = parsed.searchParams.get('title') ?? undefined
    const sharedUrl = parsed.searchParams.get('url') ?? ''
    const combined = [title, text, sharedUrl].filter(Boolean).join('\n').trim()
    return combined ? { text: combined, title } : null
  } catch {
    return null
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [profiles, setProfiles] = useState<ProfileRow[]>([])
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null)
  const [activeProfileId, setActiveProfileId] = useState<string | null>(null)
  const [vaultKey, setVaultKey] = useState<CryptoKey | null>(null)
  const [data, setData] = useState<ProfileData>(EMPTY_DATA)
  const [snapshots, setSnapshots] = useState<SnapshotRow[]>([])
  const [ready, setReady] = useState(false)
  const [toasts, setToasts] = useState<ToastMessage[]>([])
  const [systemDark, setSystemDark] = useState(false)
  const autoBackupBusy = useRef(false)

  const unlocked = vaultKey !== null && activeProfileId !== null
  const activeProfile = useMemo(() => profiles.find((p) => p.id === activeProfileId) ?? null, [profiles, activeProfileId])
  const selectedProfile = useMemo(
    () => profiles.find((p) => p.id === selectedProfileId) ?? profiles[0] ?? null,
    [profiles, selectedProfileId],
  )

  const latest = useRef({ data, activeProfile, vaultKey, unlocked, language: 'en' as LanguageCode })
  latest.current.data = data
  latest.current.activeProfile = activeProfile
  latest.current.vaultKey = vaultKey
  latest.current.unlocked = unlocked
  latest.current.language = activeProfile?.language ?? selectedProfile?.language ?? 'en'

  // Boot: load local profiles
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        let rows = await db.profiles.orderBy('createdAt').toArray()
        // Repair rows saved by older builds that predate language packs or auto-lock
        rows = rows.map((r) => ({
          ...r,
          installedPacks: r.installedPacks ?? [],
          autoLockMinutes:
            typeof r.autoLockMinutes === 'number' && r.autoLockMinutes >= 0 ? r.autoLockMinutes : AUTO_LOCK_DEFAULT_MINUTES,
        }))
        if (cancelled) return
        setProfiles(rows)
        const stored = localStorage.getItem(SELECTED_KEY)
        const initialRow = rows.find((r) => r.id === stored) ?? rows[0] ?? null
        if (initialRow) {
          await Promise.all(uniquePacks(initialRow.installedPacks ?? []).map((code) => primePack(code).catch(() => undefined)))
        }
        if (cancelled) return
        setSelectedProfileId(initialRow?.id ?? null)
      } catch (err) {
        console.error('[v0] Failed to load profiles', err)
      } finally {
        if (!cancelled) setReady(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (selectedProfileId) {
      try {
        localStorage.setItem(SELECTED_KEY, selectedProfileId)
      } catch {
        // ignore storage limits
      }
    }
  }, [selectedProfileId])

  // System theme listener
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!mq) return
    setSystemDark(mq.matches)
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const appearance: Appearance = useMemo(() => {
    if (unlocked && activeProfile) return activeProfile.appearance
    return selectedProfile?.appearance ?? DEFAULT_APPEARANCE
  }, [unlocked, activeProfile, selectedProfile])

  const isDark = appearance.theme === 'dark' || (appearance.theme === 'system' && systemDark)

  const language: LanguageCode = useMemo(() => {
    const raw = unlocked && activeProfile ? activeProfile.language : (selectedProfile?.language ?? 'en')
    if (raw === 'en') return 'en'
    const installed = unlocked && activeProfile ? activeProfile.installedPacks : (selectedProfile?.installedPacks ?? [])
    return installed.includes(raw) ? raw : 'en'
  }, [unlocked, activeProfile, selectedProfile])

  // Text size scaling on the root element so every rem based size follows
  useEffect(() => {
    const scale = { compact: 0.9, standard: 1, large: 1.15, xlarge: 1.3 }[appearance.textSize] ?? 1
    document.documentElement.style.fontSize = `${16 * scale}px`
  }, [appearance.textSize])

  // Urdu reads right to left, so mirror the whole frame while it is active
  useEffect(() => {
    document.documentElement.lang = language
    document.documentElement.dir = language === 'ur' ? 'rtl' : 'ltr'
  }, [language])

  const t = useCallback((key: string, vars?: Record<string, string | number>) => translate(language, key, vars), [language])

  const toast = useCallback((message: string, tone: 'default' | 'error' = 'default') => {
    const id = randomId()
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }])
    setTimeout(() => {
      setToasts((prev) => prev.filter((x) => x.id !== id))
    }, 2800)
  }, [])

  const refreshSnapshots = useCallback(async (profileId: string) => {
    const rows = await db.snapshots.where('profileId').equals(profileId).sortBy('createdAt')
    setSnapshots(rows.reverse())
  }, [])

  const patchProfile = useCallback(async (id: string, patch: Partial<ProfileRow>): Promise<ProfileRow | null> => {
    const row = await db.profiles.get(id)
    if (!row) return null
    const next = { ...row, ...patch }
    await db.profiles.put(next)
    setProfiles((prev) => prev.map((p) => (p.id === id ? next : p)))
    return next
  }, [])

  const finishUnlock = useCallback(
    async (row: ProfileRow, key: CryptoKey) => {
      const needed = uniquePacks([...(row.installedPacks ?? []), ...(row.language !== 'en' ? [row.language] : [])])
      await Promise.all(needed.map((code) => primePack(code).catch(() => undefined)))
      const loaded = await loadProfileData(row.id, key)
      setVaultKey(key)
      setActiveProfileId(row.id)
      setSelectedProfileId(row.id)
      setData(loaded)
      await refreshSnapshots(row.id)
    },
    [refreshSnapshots],
  )

  const selectProfile = useCallback((id: string) => {
    setSelectedProfileId(id)
  }, [])

  const createProfileInternal = useCallback(
    async (input: CreateProfileInput & { installedPacks?: LanguageCode[]; autoLockMinutes?: number; autoBackupFrequency?: BackupFrequency; existingKey?: CryptoKey }) => {
      const salt = bufToB64(randomBytes(16))
      const kek = await deriveKEK(input.pin, salt, KDF_ITERATIONS)
      const key = input.existingKey ?? (await generateVaultKey())
      const wrapped = await wrapVaultKey(key, kek)
      const pinCheck = await createPinCheck(kek)
      const packs = uniquePacks([...(input.installedPacks ?? []), ...(input.language !== 'en' ? [input.language] : [])])
      const row = makeProfileRow({
        name: input.name,
        pinLength: input.pinLength,
        avatarColor: input.avatarColor,
        avatarPreset: input.avatarPreset,
        avatarImage: input.avatarImage,
        language: input.language,
        appearance: input.appearance ?? DEFAULT_APPEARANCE,
        pinSalt: salt,
        pinCheck,
        wrappedKey: wrapped,
        installedPacks: packs,
        autoLockMinutes: input.autoLockMinutes ?? AUTO_LOCK_DEFAULT_MINUTES,
        autoBackupFrequency: input.autoBackupFrequency ?? 'weekly',
      })
      await db.profiles.put(row)
      for (const code of packs) {
        await storePack(code)
      }
      setProfiles((prev) => [...prev, row])
      return { row, key }
    },
    [],
  )

  const enrolBiometricImpl = useCallback(
    async (profileId: string, key: CryptoKey): Promise<boolean> => {
      try {
        if (!(await platformAuthenticatorAvailable())) return false
        if (isNativePlatform()) {
          await NativeBiometric.verifyIdentity({
            title: 'CashWarden',
            subtitle: 'Enable fingerprint or face unlock',
            reason: 'Confirm your identity to unlock CashWarden faster on this phone',
          })
          const bio = await createBiometricWrap(key)
          const bioRow: BiometricRow = {
            profileId,
            credentialId: 'native-biometric',
            deviceKey: bio.deviceKey,
            wrappedKey: bio.wrappedKey,
          }
          await db.biometric.put(bioRow)
          await patchProfile(profileId, { biometricEnabled: true })
          return true
        }
        const credential = (await navigator.credentials.create({
          publicKey: {
            challenge: randomBytes(32) as BufferSource,
            rp: { name: 'CashWarden' },
            user: {
              id: new TextEncoder().encode(profileId),
              name: profileId,
              displayName: 'CashWarden profile',
            },
            pubKeyCredParams: [
              { type: 'public-key', alg: -7 },
              { type: 'public-key', alg: -257 },
            ],
            authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'preferred', residentKey: 'preferred' },
            timeout: 60000,
            attestation: 'none',
          },
        })) as PublicKeyCredential | null
        if (!credential) return false
        const bio = await createBiometricWrap(key)
        const bioRow: BiometricRow = {
          profileId,
          credentialId: bufToB64(credential.rawId),
          deviceKey: bio.deviceKey,
          wrappedKey: bio.wrappedKey,
        }
        await db.biometric.put(bioRow)
        await patchProfile(profileId, { biometricEnabled: true })
        return true
      } catch (err) {
        console.warn('[v0] Biometric setup failed', err)
        return false
      }
    },
    [patchProfile],
  )

  const createProfile = useCallback(
    async (input: CreateProfileInput) => {
      const { row, key } = await createProfileInternal(input)
      if (input.enableBiometric) {
        await enrolBiometricImpl(row.id, key)
      }
      await finishUnlock(row, key)
    },
    [createProfileInternal, finishUnlock, enrolBiometricImpl],
  )

  const unlock = useCallback(
    async (pin: string): Promise<boolean> => {
      const row = profiles.find((p) => p.id === (selectedProfileId ?? profiles[0]?.id))
      if (!row) return false
      try {
        const kek = await deriveKEK(pin, row.pinSalt, row.kdfIterations)
        const valid = await verifyPinCheck(kek, row.pinCheck)
        if (!valid) return false
        const key = await unwrapVaultKey(row.wrappedKey, kek)
        await finishUnlock(row, key)
        return true
      } catch (err) {
        console.warn('[v0] Unlock failed', err)
        return false
      }
    },
    [profiles, selectedProfileId, finishUnlock],
  )

  const biometricAvailable = useCallback(async (): Promise<boolean> => platformAuthenticatorAvailable(), [])

  const enableBiometric = useCallback(async (): Promise<boolean> => {
    const row = latest.current.activeProfile
    const key = latest.current.vaultKey
    if (!row || !key) return false
    return enrolBiometricImpl(row.id, key)
  }, [enrolBiometricImpl])

  const disableBiometric = useCallback(async () => {
    if (!activeProfile) return
    await db.biometric.delete(activeProfile.id)
    await patchProfile(activeProfile.id, { biometricEnabled: false })
  }, [activeProfile, patchProfile])

  const unlockWithBiometric = useCallback(async (): Promise<boolean> => {
    const row = selectedProfile
    if (!row || !row.biometricEnabled) return false
    try {
      const bio = await db.biometric.get(row.id)
      if (!bio) return false
      if (isNativePlatform() || bio.credentialId === 'native-biometric') {
        await NativeBiometric.verifyIdentity({
          title: 'Unlock CashWarden',
          subtitle: row.name,
          reason: 'Verify your identity to open your encrypted vault',
        })
        const key = await unwrapWithDeviceKey(bio.deviceKey, bio.wrappedKey)
        await finishUnlock(row, key)
        return true
      }
      const assertion = await navigator.credentials.get({
        publicKey: {
          challenge: randomBytes(32) as BufferSource,
          allowCredentials: [{ type: 'public-key', id: b64ToBytes(bio.credentialId) as BufferSource }],
          userVerification: 'preferred',
          timeout: 60000,
        },
      })
      if (!assertion) return false
      const key = await unwrapWithDeviceKey(bio.deviceKey, bio.wrappedKey)
      await finishUnlock(row, key)
      return true
    } catch (err) {
      console.warn('[v0] Biometric unlock failed', err)
      return false
    }
  }, [selectedProfile, finishUnlock])

  const lock = useCallback(() => {
    setVaultKey(null)
    setActiveProfileId(null)
    setData(EMPTY_DATA)
    setSnapshots([])
  }, [])

  const deleteActiveProfile = useCallback(async () => {
    const id = activeProfileId
    if (!id) return
    await db.profiles.delete(id)
    await clearProfileTables(id)
    const remaining = profiles.filter((p) => p.id !== id)
    setProfiles(remaining)
    setVaultKey(null)
    setActiveProfileId(null)
    setData(EMPTY_DATA)
    setSnapshots([])
    setSelectedProfileId(remaining[0]?.id ?? null)
  }, [activeProfileId, profiles])

  const notifySettingChanged = useCallback(() => {
    toast(translate(latest.current.language, 'setting_changed'))
  }, [toast])

  const updateProfile = useCallback(
    async (
      patch: Partial<Pick<ProfileRow, 'name' | 'avatarColor' | 'avatarPreset' | 'avatarImage' | 'language' | 'autoLockMinutes' | 'appearance'>>,
    ) => {
      const id = activeProfileId ?? selectedProfileId
      if (!id) return
      await patchProfile(id, patch)
      notifySettingChanged()
    },
    [activeProfileId, selectedProfileId, patchProfile, notifySettingChanged],
  )

  const updateAppearance = useCallback(
    async (patch: Partial<Appearance>) => {
      if (!activeProfile) return
      const next = { ...activeProfile.appearance, ...patch }
      await patchProfile(activeProfile.id, { appearance: next })
      notifySettingChanged()
    },
    [activeProfile, patchProfile, notifySettingChanged],
  )

  const installPack = useCallback(
    async (code: LanguageCode) => {
      const profile = latest.current.activeProfile
      if (!profile || code === 'en') return
      await storePack(code)
      // Re-read the row so installing several packs in a row keeps every earlier pick.
      const row = await db.profiles.get(profile.id)
      if (!row) return
      const packs = uniquePacks([...(row.installedPacks ?? []), code])
      await patchProfile(row.id, { installedPacks: packs })
    },
    [patchProfile],
  )

  const setLanguage = useCallback(
    async (code: LanguageCode) => {
      if (!activeProfile) return
      if (code !== 'en' && !activeProfile.installedPacks.includes(code)) return
      await patchProfile(activeProfile.id, { language: code })
      toast(translate(code, 'setting_changed'))
    },
    [activeProfile, patchProfile, toast],
  )

  const removePack = useCallback(
    async (code: LanguageCode) => {
      if (!activeProfile || code === 'en') return
      const packs = activeProfile.installedPacks.filter((c) => c !== code)
      const patch: Partial<ProfileRow> = { installedPacks: packs }
      if (activeProfile.language === code) patch.language = 'en'
      await patchProfile(activeProfile.id, patch)
      // Packs are cached per device; only drop the stored copy when no other profile needs it.
      const stillUsed = profiles.some((p) => p.id !== activeProfile.id && p.installedPacks?.includes(code))
      if (!stillUsed) {
        await db.packs.delete(code)
        unregisterPack(code)
      }
    },
    [activeProfile, patchProfile, profiles],
  )

  const changePin = useCallback(
    async (oldPin: string, newPin: string, pinLength: 4 | 6): Promise<boolean> => {
      if (!activeProfile || !vaultKey) return false
      try {
        const oldKek = await deriveKEK(oldPin, activeProfile.pinSalt, activeProfile.kdfIterations)
        const valid = await verifyPinCheck(oldKek, activeProfile.pinCheck)
        if (!valid) return false
        const salt = bufToB64(randomBytes(16))
        const newKek = await deriveKEK(newPin, salt, KDF_ITERATIONS)
        const wrapped = await wrapVaultKey(vaultKey, newKek)
        const pinCheck = await createPinCheck(newKek)
        await patchProfile(activeProfile.id, {
          pinSalt: salt,
          pinLength,
          wrappedKey: wrapped,
          pinCheck,
          kdfIterations: KDF_ITERATIONS,
        })
        return true
      } catch (err) {
        console.warn('[v0] PIN change failed', err)
        return false
      }
    },
    [activeProfile, vaultKey, patchProfile],
  )

  const requestReminderPermission = useCallback(async (): Promise<boolean> => {
    return requestNotificationPermission()
  }, [])

  // ---------- Items ----------
  const saveItem = useCallback(
    async (input: Omit<Item, 'createdAt' | 'updatedAt'> & Partial<Pick<Item, 'createdAt' | 'updatedAt'>>): Promise<Item> => {
      const profile = latest.current.activeProfile
      const key = latest.current.vaultKey
      if (!profile || !key) throw new Error('Vault is locked')
      const now = new Date().toISOString()
      const item: Item = {
        ...input,
        id: input.id || randomId(),
        createdAt: input.createdAt ?? now,
        updatedAt: now,
      }
      const enc = await encryptJson(key, item)
      await db.items.put({ id: item.id, profileId: profile.id, enc })
      setData((prev) => {
        const exists = prev.items.some((i) => i.id === item.id)
        return { ...prev, items: exists ? prev.items.map((i) => (i.id === item.id ? item : i)) : [...prev.items, item] }
      })
      return item
    },
    [],
  )

  const deleteItem = useCallback(async (id: string) => {
    const profile = latest.current.activeProfile
    const key = latest.current.vaultKey
    if (!profile || !key) return
    await db.items.delete(id)
    const linkedDocs = latest.current.data.docs.filter((d) => d.linkedItemId === id).map((d) => ({ ...d, linkedItemId: undefined }))
    for (const doc of linkedDocs) {
      await db.docs.put({ id: doc.id, profileId: profile.id, enc: await encryptJson(key, doc) })
    }
    setData((prev) => ({
      ...prev,
      items: prev.items.filter((i) => i.id !== id),
      docs: prev.docs.map((d) => (d.linkedItemId === id ? { ...d, linkedItemId: undefined } : d)),
    }))
  }, [])

  // ---------- Documents ----------
  const addDocument = useCallback(async (input: AddDocumentInput): Promise<DocMeta> => {
    const profile = latest.current.activeProfile
    const key = latest.current.vaultKey
    if (!profile || !key) throw new Error('Vault is locked')
    const bytes = await input.file.arrayBuffer()
    const enc = await encryptBytes(key, bytes)
    const id = randomId()
    await db.files.put({ id, profileId: profile.id, iv: enc.iv, data: enc.data })
    const meta: DocMeta = {
      id,
      name: input.name,
      mime: input.mime || input.file.type || 'application/octet-stream',
      size: bytes.byteLength,
      kind: input.kind,
      createdAt: new Date().toISOString(),
      linkedItemId: input.linkedItemId,
      text: input.text,
      redFlags: input.redFlags,
      source: input.source,
      pages: input.pages,
    }
    await db.docs.put({ id, profileId: profile.id, enc: await encryptJson(key, meta) })
    setData((prev) => ({ ...prev, docs: [meta, ...prev.docs] }))
    return meta
  }, [])

  const updateDocument = useCallback(async (id: string, patch: Partial<DocMeta>) => {
    const profile = latest.current.activeProfile
    const key = latest.current.vaultKey
    if (!profile || !key) return
    const existing = latest.current.data.docs.find((d) => d.id === id)
    if (!existing) return
    const next = { ...existing, ...patch, id }
    await db.docs.put({ id, profileId: profile.id, enc: await encryptJson(key, next) })
    setData((prev) => ({ ...prev, docs: prev.docs.map((d) => (d.id === id ? next : d)) }))
  }, [])

  const deleteDocument = useCallback(async (id: string) => {
    const profile = latest.current.activeProfile
    const key = latest.current.vaultKey
    if (!profile || !key) return
    await db.files.delete(id)
    await db.docs.delete(id)
    const changedItems = latest.current.data.items
      .filter((i) => i.documentIds.includes(id))
      .map((i) => ({ ...i, documentIds: i.documentIds.filter((d) => d !== id), updatedAt: new Date().toISOString() }))
    for (const item of changedItems) {
      await db.items.put({ id: item.id, profileId: profile.id, enc: await encryptJson(key, item) })
    }
    setData((prev) => ({
      ...prev,
      docs: prev.docs.filter((d) => d.id !== id),
      items: prev.items.map((i) => changedItems.find((c) => c.id === i.id) ?? i),
    }))
  }, [])

  const getDocumentBytes = useCallback(async (id: string): Promise<ArrayBuffer> => {
    const key = latest.current.vaultKey
    if (!key) throw new Error('Vault is locked')
    const row = await db.files.get(id)
    if (!row) throw new Error('File not found')
    return decryptBytes(key, row.iv, row.data)
  }, [])

  // ---------- Alerts, transactions, savings ----------
  const addSavingInternal = useCallback(async (event: Omit<SavingEvent, 'id' | 'date'>): Promise<SavingEvent> => {
    const profile = latest.current.activeProfile
    const key = latest.current.vaultKey
    if (!profile || !key) throw new Error('Vault is locked')
    const full: SavingEvent = { ...event, id: randomId(), date: new Date().toISOString() }
    await db.savings.put({ id: full.id, profileId: profile.id, enc: await encryptJson(key, full) })
    setData((prev) => ({ ...prev, savings: [...prev.savings, full] }))
    return full
  }, [])

  const importTransactions = useCallback(async (txs: Transaction[]): Promise<{ added: number; alerts: GuardAlert[] }> => {
    const profile = latest.current.activeProfile
    const key = latest.current.vaultKey
    if (!profile || !key) throw new Error('Vault is locked')
    // Parsed rows carry a stable id made from their source file and row index.
    // Deduping on that id skips a repeated import of the same file while still
    // allowing two identical same-day charges inside one statement.
    const existingIds = new Set(latest.current.data.transactions.map((t) => t.id))
    const fresh: Transaction[] = []
    for (const tx of txs) {
      const id = tx.id || randomId()
      if (existingIds.has(id)) continue
      existingIds.add(id)
      fresh.push({ ...tx, id })
    }
    if (!fresh.length) return { added: 0, alerts: [] }
    for (const tx of fresh) {
      await db.txs.put({ id: tx.id, profileId: profile.id, enc: await encryptJson(key, tx) })
    }
    const allTxs = [...latest.current.data.transactions, ...fresh]
    const freshAlerts = detectAlerts(allTxs, latest.current.data.alerts, new Set(fresh.map((t) => t.id)))
    for (const alert of freshAlerts) {
      await db.alerts.put({ id: alert.id, profileId: profile.id, enc: await encryptJson(key, alert) })
    }
    setData((prev) => ({
      ...prev,
      transactions: [...prev.transactions, ...fresh],
      alerts: [...prev.alerts, ...freshAlerts],
    }))
    return { added: fresh.length, alerts: freshAlerts }
  }, [])

  const resolveAlert = useCallback(async (id: string, savedAmount: number) => {
    const profile = latest.current.activeProfile
    const key = latest.current.vaultKey
    if (!profile || !key) return
    const alert = latest.current.data.alerts.find((a) => a.id === id)
    if (!alert) return
    const updated: GuardAlert = { ...alert, status: 'resolved', savedAmount }
    await db.alerts.put({ id, profileId: profile.id, enc: await encryptJson(key, updated) })
    setData((prev) => ({ ...prev, alerts: prev.alerts.map((a) => (a.id === id ? updated : a)) }))
    if (savedAmount > 0) {
      await addSavingInternal({ amount: savedAmount, kind: 'duplicate', label: `Saved on ${alert.merchant}`, eWaste: 0 })
    }
  }, [addSavingInternal])

  const ignoreAlert = useCallback(async (id: string) => {
    const profile = latest.current.activeProfile
    const key = latest.current.vaultKey
    if (!profile || !key) return
    const alert = latest.current.data.alerts.find((a) => a.id === id)
    if (!alert) return
    const updated: GuardAlert = { ...alert, status: 'ignored' }
    await db.alerts.put({ id, profileId: profile.id, enc: await encryptJson(key, updated) })
    setData((prev) => ({ ...prev, alerts: prev.alerts.map((a) => (a.id === id ? updated : a)) }))
  }, [])

  const addSaving = useCallback(
    async (event: Omit<SavingEvent, 'id' | 'date'>) => {
      await addSavingInternal(event)
    },
    [addSavingInternal],
  )

  const saveAISettings = useCallback(async (ai: AISettings) => {
    const profile = latest.current.activeProfile
    const key = latest.current.vaultKey
    if (!profile || !key) return
    await db.secrets.put({ profileId: profile.id, enc: await encryptJson(key, { ai }) })
    setData((prev) => ({ ...prev, ai }))
  }, [])

  // ---------- Backups ----------
  const buildSnapshotPayload = useCallback(async (profile: ProfileRow, key: CryptoKey, current: ProfileData): Promise<SnapshotPayload> => {
    const files: SnapshotPayload['files'] = []
    for (const doc of current.docs) {
      const file = await db.files.get(doc.id)
      if (file) files.push({ id: doc.id, iv: file.iv, dataB64: bufToB64(file.data) })
    }
    return {
      version: 1,
      takenAt: new Date().toISOString(),
      data: current,
      files,
      appearance: profile.appearance,
      language: profile.language,
      installedPacks: profile.installedPacks,
    }
  }, [])

  const runAutoBackup = useCallback(
    async (force = false): Promise<SnapshotRow | null> => {
      const profile = latest.current.activeProfile
      const key = latest.current.vaultKey
      if (!profile || !key || !latest.current.unlocked) return null
      const freq = profile.autoBackup.frequency
      if (!force) {
        if (freq === 'never') return null
        const last = profile.autoBackup.lastBackupAt
        if (last) {
          const interval = freq === '24h' ? 86400000 : freq === 'weekly' ? 7 * 86400000 : 30 * 86400000
          if (Date.now() - new Date(last).getTime() < interval) return null
        }
      }
      const payload = await buildSnapshotPayload(profile, key, latest.current.data)
      const enc = await encryptJson(key, payload)
      const row: SnapshotRow = {
        id: randomId(),
        profileId: profile.id,
        createdAt: new Date().toISOString(),
        size: new Blob([enc]).size,
        enc,
      }
      await db.snapshots.put(row)
      // Strict 2-snapshot retention: delete anything older than the latest two
      const all = await db.snapshots.where('profileId').equals(profile.id).sortBy('createdAt')
      for (const old of all.slice(0, Math.max(0, all.length - 2))) {
        await db.snapshots.delete(old.id)
      }
      await patchProfile(profile.id, { autoBackup: { ...profile.autoBackup, lastBackupAt: row.createdAt } })
      await refreshSnapshots(profile.id)
      return row
    },
    [buildSnapshotPayload, patchProfile, refreshSnapshots],
  )

  const applySnapshotPayload = useCallback(
    async (snapshot: SnapshotPayload): Promise<boolean> => {
      const profile = latest.current.activeProfile
      const key = latest.current.vaultKey
      if (!profile || !key) return false
      const nextData: ProfileData = {
        items: snapshot.data.items ?? [],
        docs: snapshot.data.docs ?? [],
        transactions: snapshot.data.transactions ?? [],
        alerts: snapshot.data.alerts ?? [],
        savings: snapshot.data.savings ?? [],
        ai: { ...DEFAULT_AI, ...(snapshot.data.ai ?? {}) },
      }
      await writeAllTables(profile.id, key, nextData)
      await db.files.where('profileId').equals(profile.id).delete()
      for (const f of snapshot.files ?? []) {
        await db.files.put({ id: f.id, profileId: profile.id, iv: f.iv, data: b64ToBytes(f.dataB64).buffer as ArrayBuffer })
      }
      const packs = uniquePacks([...(snapshot.installedPacks ?? []), ...(snapshot.language && snapshot.language !== 'en' ? [snapshot.language] : [])])
      await patchProfile(profile.id, {
        appearance: { ...DEFAULT_APPEARANCE, ...snapshot.appearance },
        language: snapshot.language ?? 'en',
        installedPacks: packs,
      })
      setData(nextData)
      return true
    },
    [patchProfile],
  )

  const restoreSnapshot = useCallback(
    async (id: string): Promise<boolean> => {
      const key = latest.current.vaultKey
      if (!key) return false
      const row = await db.snapshots.get(id)
      if (!row) return false
      try {
        const payload = await decryptJson<SnapshotPayload>(key, row.enc)
        return await applySnapshotPayload(payload)
      } catch (err) {
        console.error('[v0] Snapshot restore failed', err)
        return false
      }
    },
    [applySnapshotPayload],
  )

  const clearSnapshots = useCallback(async () => {
    const profile = latest.current.activeProfile
    if (!profile) return
    await db.snapshots.where('profileId').equals(profile.id).delete()
    setSnapshots([])
  }, [])

  const buildBackupPayload = useCallback(async (profile: ProfileRow, key: CryptoKey, current: ProfileData): Promise<BackupPayload> => {
    const files: BackupPayload['files'] = []
    for (const doc of current.docs) {
      const file = await db.files.get(doc.id)
      if (!file) continue
      try {
        const plain = await decryptBytes(key, file.iv, file.data)
        files.push({ id: doc.id, bytesB64: bufToB64(plain) })
      } catch {
        console.warn('[v0] Skipping unreadable file while exporting', doc.id)
      }
    }
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      profile: {
        name: profile.name,
        avatarColor: profile.avatarColor,
        avatarPreset: profile.avatarPreset,
        avatarImage: profile.avatarImage,
        appearance: profile.appearance,
        language: profile.language,
        installedPacks: profile.installedPacks,
        autoLockMinutes: profile.autoLockMinutes,
        autoBackupFrequency: profile.autoBackup.frequency,
      },
      data: current,
      files,
    }
  }, [])

  const createManualBackup = useCallback(
    async (passphrase: string): Promise<string> => {
      const profile = latest.current.activeProfile
      const key = latest.current.vaultKey
      if (!profile || !key) throw new Error('Vault is locked')
      const payload = await buildBackupPayload(profile, key, latest.current.data)
      return encryptBackupArchive(passphrase, payload)
    },
    [buildBackupPayload],
  )

  const restoreBackupFromArchive = useCallback(
    async (archiveText: string, passphrase: string, newPin: string, pinLength: 4 | 6): Promise<{ ok: boolean; error?: 'wrong' | 'failed' }> => {
      let payload: BackupPayload
      try {
        payload = await decryptBackupArchive<BackupPayload>(passphrase, archiveText)
      } catch {
        return { ok: false, error: 'wrong' }
      }
      try {
        if (!payload || payload.version !== 1 || !payload.data || !payload.profile) return { ok: false, error: 'failed' }
        const existingNames = (await db.profiles.toArray()).map((p) => p.name.toLowerCase())
        const baseName = (payload.profile.name || 'Restored').trim()
        let name = baseName
        if (existingNames.includes(name.toLowerCase())) name = `${baseName} restored`
        let suffix = 2
        while (existingNames.includes(name.toLowerCase())) {
          name = `${baseName} restored ${suffix}`
          suffix += 1
        }
        const language = payload.profile.language ?? 'en'
        const packs = uniquePacks([...(payload.profile.installedPacks ?? []), ...(language !== 'en' ? [language] : [])])
        const { row, key } = await createProfileInternal({
          name,
          pin: newPin,
          pinLength,
          avatarColor: payload.profile.avatarColor || AVATAR_COLORS[0],
          avatarPreset: payload.profile.avatarPreset,
          avatarImage: payload.profile.avatarImage,
          language,
          appearance: { ...DEFAULT_APPEARANCE, ...payload.profile.appearance },
          installedPacks: packs,
          autoLockMinutes: payload.profile.autoLockMinutes ?? AUTO_LOCK_DEFAULT_MINUTES,
          autoBackupFrequency: payload.profile.autoBackupFrequency ?? 'weekly',
        })
        const restored = remapRestoredPayload(payload)
        const nextData: ProfileData = {
          items: restored.data.items ?? [],
          docs: restored.data.docs ?? [],
          transactions: restored.data.transactions ?? [],
          alerts: restored.data.alerts ?? [],
          savings: restored.data.savings ?? [],
          ai: { ...DEFAULT_AI, ...(restored.data.ai ?? {}) },
        }
        await writeAllTables(row.id, key, nextData)
        for (const f of restored.files ?? []) {
          const bytes = b64ToBytes(f.bytesB64)
          const enc = await encryptBytes(key, bytes)
          await db.files.put({ id: f.id, profileId: row.id, iv: enc.iv, data: enc.data })
        }
        await finishUnlock(row, key)
        return { ok: true }
      } catch (err) {
        console.error('[v0] Backup restore failed', err)
        return { ok: false, error: 'failed' }
      }
    },
    [createProfileInternal, finishUnlock],
  )

  const exportSnapshotAsBackup = useCallback(
    async (id: string, passphrase: string): Promise<string | null> => {
      const profile = latest.current.activeProfile
      const key = latest.current.vaultKey
      if (!profile || !key) return null
      const row = await db.snapshots.get(id)
      if (!row) return null
      try {
        const snapshot = await decryptJson<SnapshotPayload>(key, row.enc)
        const files: BackupPayload['files'] = []
        for (const f of snapshot.files ?? []) {
          try {
            const plain = await decryptBytes(key, f.iv, b64ToBytes(f.dataB64))
            files.push({ id: f.id, bytesB64: bufToB64(plain) })
          } catch {
            // skip unreadable file
          }
        }
        const payload: BackupPayload = {
          version: 1,
          exportedAt: new Date().toISOString(),
          profile: {
            name: profile.name,
            avatarColor: profile.avatarColor,
            avatarPreset: profile.avatarPreset,
            avatarImage: profile.avatarImage,
            appearance: snapshot.appearance,
            language: snapshot.language,
            installedPacks: snapshot.installedPacks,
            autoLockMinutes: profile.autoLockMinutes,
            autoBackupFrequency: profile.autoBackup.frequency,
          },
          data: snapshot.data,
          files,
        }
        return encryptBackupArchive(passphrase, payload)
      } catch (err) {
        console.error('[v0] Snapshot export failed', err)
        return null
      }
    },
    [],
  )

  const setAutoBackupFrequency = useCallback(
    async (frequency: BackupFrequency) => {
      if (!activeProfile) return
      await patchProfile(activeProfile.id, { autoBackup: { ...activeProfile.autoBackup, frequency } })
      notifySettingChanged()
      scheduleNativeBackgroundBackup(frequency)
      if (frequency !== 'never') {
        setTimeout(() => {
          if (autoBackupBusy.current) return
          autoBackupBusy.current = true
          runAutoBackup(false)
            .catch(() => null)
            .finally(() => {
              autoBackupBusy.current = false
            })
        }, 100)
      }
    },
    [activeProfile, patchProfile, runAutoBackup, notifySettingChanged],
  )

  // Foreground auto-backup scheduler: checks on unlock and every five minutes
  useEffect(() => {
    if (!unlocked) return
    let disposed = false
    const tick = async () => {
      if (disposed || autoBackupBusy.current) return
      autoBackupBusy.current = true
      try {
        await runAutoBackup(false)
      } catch (err) {
        console.warn('[v0] Auto backup check failed', err)
      } finally {
        autoBackupBusy.current = false
      }
    }
    const start = setTimeout(tick, 1600)
    const interval = setInterval(tick, 5 * 60 * 1000)
    return () => {
      disposed = true
      clearTimeout(start)
      clearInterval(interval)
    }
  }, [unlocked, activeProfileId, runAutoBackup])

  // Reminders: browser notifications plus native scheduling
  useEffect(() => {
    if (!unlocked) return
    const fired = fireBrowserReminders(data.items, language)
    if (fired.length) {
      const key = vaultKey
      const profile = activeProfile
      if (!key || !profile) return
      ;(async () => {
        const updatedItems: Item[] = []
        for (const item of data.items) {
          if (!item.id || !fired.includes(item.id)) continue
          const next: Item = { ...item, reminderFiredFor: item.expiryDate, updatedAt: new Date().toISOString() }
          updatedItems.push(next)
          await db.items.put({ id: next.id, profileId: profile.id, enc: await encryptJson(key, next) })
        }
        if (updatedItems.length) {
          setData((prev) => ({
            ...prev,
            items: prev.items.map((i) => updatedItems.find((u) => u.id === i.id) ?? i),
          }))
        }
      })().catch((err) => console.warn('[v0] Reminder update failed', err))
    }
    scheduleNativeReminders(data.items, language).catch(() => undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unlocked, activeProfileId, data.items.length, language])

  // Shared content from Android share intents
  useEffect(() => {
    let remove: (() => void) | undefined
    ;(async () => {
      try {
        if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
          navigator.serviceWorker.addEventListener('message', () => undefined)
        }
        remove = () => undefined
      } catch {
        remove = () => undefined
      }
    })()
    return () => remove?.()
  }, [])

  const value: AppContextValue = {
    ready,
    profiles,
    selectedProfile,
    activeProfile,
    unlocked,
    vaultKey,
    data,
    snapshots,
    appearance,
    isDark,
    language,
    t,
    toasts,
    toast,
    selectProfile,
    createProfile,
    unlock,
    biometricAvailable,
    unlockWithBiometric,
    lock,
    deleteActiveProfile,
    updateProfile,
    updateAppearance,
    setLanguage,
    installPack,
    removePack,
    changePin,
    enableBiometric,
    disableBiometric,
    requestReminderPermission,
    saveItem,
    deleteItem,
    addDocument,
    updateDocument,
    deleteDocument,
    getDocumentBytes,
    importTransactions,
    resolveAlert,
    ignoreAlert,
    addSaving,
    saveAISettings,
    createManualBackup,
    restoreBackupFromArchive,
    setAutoBackupFrequency,
    runAutoBackup,
    restoreSnapshot,
    exportSnapshotAsBackup,
    clearSnapshots,
  }

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function readSharedLaunch(): { text: string; title?: string } | null {
  return readShareParams()
}
