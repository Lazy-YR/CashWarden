export type Category =
  | 'warranty'
  | 'subscription'
  | 'return'
  | 'giftcard'
  | 'insurance'
  | 'amc'
  | 'medicine'
  | 'renewal'

export type ItemStatus = 'active' | 'completed' | 'claimed' | 'cancelled' | 'redeemed' | 'refunded'

export type RedFlagSeverity = 'high' | 'watch'

export interface RedFlag {
  ruleId: string
  severity: RedFlagSeverity
  excerpt: string
}

export interface Item {
  id: string
  category: Category
  title: string
  brand?: string
  store?: string
  amount?: number
  serial?: string
  model?: string
  purchaseDate?: string
  expiryDate?: string
  cycle?: 'weekly' | 'monthly' | 'quarterly' | 'yearly'
  balance?: number
  code?: string
  supportPhone?: string
  supportEmail?: string
  notes?: string
  reminderLeadDays?: number
  status: ItemStatus
  statusAt?: string
  ocrText?: string
  redFlags?: RedFlag[]
  documentIds: string[]
  reminderFiredFor?: string
  reminderDismissedFor?: string
  createdAt: string
  updatedAt: string
}

export type DocKind = 'image' | 'pdf' | 'sheet' | 'other'

export interface DocMeta {
  id: string
  name: string
  mime: string
  size: number
  kind: DocKind
  createdAt: string
  linkedItemId?: string
  text?: string
  redFlags?: RedFlag[]
  source?: string
  pages?: number
}

export interface Transaction {
  id: string
  date: string
  merchant: string
  amount: number
  type: 'debit' | 'credit'
  sourceDocId?: string
  sourceName?: string
}

export type AlertKind = 'duplicate' | 'repeat' | 'spike'

export interface GuardAlert {
  id: string
  kind: AlertKind
  merchant: string
  amount: number
  avgAmount?: number
  percent?: number
  dates: string[]
  count?: number
  status: 'open' | 'resolved' | 'ignored'
  savedAmount?: number
  createdAt: string
  sourceName?: string
}

export type SavingKind = 'subscription' | 'giftcard' | 'refund' | 'duplicate' | 'warranty' | 'other'

export interface SavingEvent {
  id: string
  amount: number
  kind: SavingKind
  label: string
  eWaste: number
  date: string
}

export type Accent = 'forest' | 'terracotta' | 'indigo' | 'marigold' | 'slate'
export type ThemeMode = 'light' | 'dark' | 'system'
export type TextSize = 'compact' | 'standard' | 'large' | 'xlarge'
export type MotionSetting = 'playful' | 'subtle' | 'reduced'

export interface Appearance {
  theme: ThemeMode
  accent: Accent
  textSize: TextSize
  motion: MotionSetting
}

export const DEFAULT_APPEARANCE: Appearance = {
  theme: 'light',
  accent: 'forest',
  textSize: 'standard',
  motion: 'playful',
}

export type LanguageCode =
  | 'en'
  | 'hi'
  | 'te'
  | 'ta'
  | 'mr'
  | 'kn'
  | 'bn'
  | 'gu'
  | 'ml'
  | 'pa'
  | 'or'
  | 'ur'
  | 'sa'
  | 'mai'
  | 'bhb'
  | 'sat'
  | 'as'

export type BackupFrequency = '24h' | 'weekly' | 'monthly' | 'never'

export type AIProvider = 'gemini' | 'openai' | 'anthropic' | 'custom'

export interface AISettings {
  provider: AIProvider
  apiKey: string
  model: string
  baseUrl: string
}

export const DEFAULT_AI: AISettings = { provider: 'gemini', apiKey: '', model: '', baseUrl: '' }

export interface BiometricWrap {
  cipher: string
  iv: string
}

export interface ProfileRow {
  id: string
  name: string
  avatarColor: string
  avatarPreset?: string
  avatarImage?: string
  createdAt: string
  pinLength: 4 | 6
  kdfIterations: number
  pinSalt: string
  pinCheck: string
  wrappedKey: BiometricWrap
  appearance: Appearance
  language: LanguageCode
  autoLockMinutes: number
  autoBackup: { frequency: BackupFrequency; lastBackupAt?: string }
  biometricEnabled: boolean
  installedPacks: LanguageCode[]
}

export interface BiometricRow {
  profileId: string
  credentialId: string
  deviceKey: CryptoKey
  wrappedKey: BiometricWrap
}

export interface SnapshotRow {
  id: string
  profileId: string
  createdAt: string
  size: number
  enc: string
}

export interface ProfileData {
  items: Item[]
  docs: DocMeta[]
  transactions: Transaction[]
  alerts: GuardAlert[]
  savings: SavingEvent[]
  ai: AISettings
}

export const EMPTY_DATA: ProfileData = {
  items: [],
  docs: [],
  transactions: [],
  alerts: [],
  savings: [],
  ai: { ...DEFAULT_AI },
}

export const AVATAR_COLORS = ['#14452F', '#A84A24', '#2B3F6B', '#A06407', '#7A4B7E', '#0F6B6B', '#5B4636']

/** Bundled on-device profile pictures. Uploaded photos are stored beside these in the local profile row. */
export const AVATAR_PRESETS = [
  { id: 'lotus', label: 'Lotus', src: '/avatars/lotus.png' },
  { id: 'peacock', label: 'Peacock', src: '/avatars/peacock.png' },
  { id: 'rickshaw', label: 'Auto', src: '/avatars/rickshaw.png' },
  { id: 'elephant', label: 'Elephant', src: '/avatars/elephant.png' },
  { id: 'chai', label: 'Chai', src: '/avatars/chai.png' },
  { id: 'kite', label: 'Kite', src: '/avatars/kite.png' },
] as const

export const AUTO_LOCK_DEFAULT_MINUTES = 5

export const CATEGORY_META: Record<Category, { color: string; defaultLead: number }> = {
  warranty: { color: '#14452F', defaultLead: 30 },
  subscription: { color: '#A06407', defaultLead: 2 },
  return: { color: '#A84A24', defaultLead: 1 },
  giftcard: { color: '#7A4B7E', defaultLead: 14 },
  insurance: { color: '#2B3F6B', defaultLead: 30 },
  amc: { color: '#0F6B6B', defaultLead: 30 },
  medicine: { color: '#B3261E', defaultLead: 30 },
  renewal: { color: '#5B4636', defaultLead: 7 },
}
