import type { LanguageCode } from '@/types'
import en from './locales/en'
import hi from './locales/hi'
import te from './locales/te'
import ta from './locales/ta'
import mr from './locales/mr'
import kn from './locales/kn'
import bn from './locales/bn'
import gu from './locales/gu'
import ml from './locales/ml'
import pa from './locales/pa'
import or from './locales/or'
import ur from './locales/ur'
import sa from './locales/sa'
import mai from './locales/mai'
import bhb from './locales/bhb'
import sat from './locales/sat'
import asLocale from './locales/as'

const PACKS: Record<LanguageCode, Record<string, string>> = {
  en: en as unknown as Record<string, string>,
  hi: hi as unknown as Record<string, string>,
  te: te as unknown as Record<string, string>,
  ta: ta as unknown as Record<string, string>,
  mr: mr as unknown as Record<string, string>,
  kn: kn as unknown as Record<string, string>,
  bn: bn as unknown as Record<string, string>,
  gu: gu as unknown as Record<string, string>,
  ml: ml as unknown as Record<string, string>,
  pa: pa as unknown as Record<string, string>,
  or: or as unknown as Record<string, string>,
  ur: ur as unknown as Record<string, string>,
  sa: sa as unknown as Record<string, string>,
  mai: mai as unknown as Record<string, string>,
  bhb: bhb as unknown as Record<string, string>,
  sat: sat as unknown as Record<string, string>,
  as: asLocale as unknown as Record<string, string>,
}

// Dictionaries loaded from the offline pack store in IndexedDB for the active profile.
const installedPacks = new Map<LanguageCode, Record<string, string>>()
const sizeCache = new Map<LanguageCode, number>()

const BASE_META: Array<{ code: LanguageCode; name: string; native: string }> = [
  { code: 'en', name: 'English', native: 'English' },
  { code: 'hi', name: 'Hindi', native: 'हिन्दी' },
  { code: 'te', name: 'Telugu', native: 'తెలుగు' },
  { code: 'ta', name: 'Tamil', native: 'தமிழ்' },
  { code: 'mr', name: 'Marathi', native: 'मराठी' },
  { code: 'kn', name: 'Kannada', native: 'ಕನ್ನಡ' },
  { code: 'bn', name: 'Bengali', native: 'বাংলা' },
  { code: 'gu', name: 'Gujarati', native: 'ગુજરાતી' },
  { code: 'ml', name: 'Malayalam', native: 'മലയാളം' },
  { code: 'pa', name: 'Punjabi', native: 'ਪੰਜਾਬੀ' },
  { code: 'or', name: 'Odia', native: 'ଓଡ଼ିଆ' },
  { code: 'ur', name: 'Urdu', native: 'اردو' },
  { code: 'sa', name: 'Sanskrit', native: 'संस्कृतम्' },
  { code: 'mai', name: 'Maithili', native: 'मैथिली' },
  { code: 'bhb', name: 'Bhilli', native: 'भीली' },
  { code: 'sat', name: 'Santali', native: 'ᱥᱟᱱᱛᱟᱲᱤ' },
  { code: 'as', name: 'Assamese', native: 'অসমীয়া' },
]

/** The bundled dictionary for a language, ready to be written into offline storage. */
export function packDictionary(code: LanguageCode): Record<string, string> {
  return PACKS[code] ?? {}
}

/** Real UTF-8 byte size of the packed dictionary, used for the pack size labels. */
export function packSizeBytes(code: LanguageCode): number {
  if (code === 'en') return 0
  const cached = sizeCache.get(code)
  if (cached !== undefined) return cached
  const bytes = new TextEncoder().encode(JSON.stringify(packDictionary(code))).length
  sizeCache.set(code, bytes)
  return bytes
}

export function packSizeLabel(code: LanguageCode): string {
  if (code === 'en') return 'Built in'
  const kb = Math.max(1, Math.round(packSizeBytes(code) / 1024))
  return `${kb} KB`
}

export interface LanguageInfo {
  code: LanguageCode
  name: string
  native: string
  sizeLabel: string
  sizeBytes: number
}

export const LANGUAGES: LanguageInfo[] = BASE_META.map((meta) => ({
  ...meta,
  sizeLabel: packSizeLabel(meta.code),
  sizeBytes: packSizeBytes(meta.code),
}))

export function languageInfo(code: LanguageCode): LanguageInfo {
  return LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[0]
}

/** Makes a persisted pack dictionary available to the translator. */
export function registerPack(code: LanguageCode, dict: Record<string, string>): void {
  if (code === 'en') return
  installedPacks.set(code, dict)
}

export function unregisterPack(code: LanguageCode): void {
  installedPacks.delete(code)
}

export function isPackRegistered(code: LanguageCode): boolean {
  return code === 'en' || installedPacks.has(code)
}

export function translate(lang: LanguageCode, key: string, vars?: Record<string, string | number>): string {
  const pack = (lang !== 'en' ? installedPacks.get(lang) : undefined) ?? PACKS[lang] ?? PACKS.en
  let text = pack[key] ?? PACKS.en[key] ?? key
  if (vars) {
    text = text.replace(/\{(\w+)\}/g, (match, name: string) => (vars[name] !== undefined ? String(vars[name]) : match))
  }
  return text
}
