import type { LanguageCode } from '@/types'

export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ')
}

const LOCALE: Record<LanguageCode, string> = {
  en: 'en-IN',
  hi: 'hi-IN',
  te: 'te-IN',
  ta: 'ta-IN',
  mr: 'mr-IN',
  kn: 'kn-IN',
  bn: 'bn-IN',
  gu: 'gu-IN',
  ml: 'ml-IN',
  pa: 'pa-IN',
  or: 'or-IN',
  ur: 'ur-IN',
  sa: 'sa-IN',
  mai: 'mai-IN',
  bhb: 'bhb-IN',
  sat: 'sat-IN',
  as: 'as-IN',
}

export function localeOf(lang: LanguageCode): string {
  return LOCALE[lang] ?? 'en-IN'
}

export function formatINR(amount: number, opts?: { decimals?: boolean }): string {
  const decimals = opts?.decimals ?? (Math.abs(amount % 1) > 0.001)
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: decimals ? 2 : 0,
      maximumFractionDigits: decimals ? 2 : 0,
    }).format(amount)
  } catch {
    return `₹${amount.toFixed(decimals ? 2 : 0)}`
  }
}

export function formatNumberIN(n: number): string {
  try {
    return new Intl.NumberFormat('en-IN').format(n)
  } catch {
    return String(n)
  }
}

/** Converts a YYYY-MM-DD string to a local-midnight Date. */
export function parseISODate(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  if (!m) return null
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return Number.isNaN(d.getTime()) ? null : d
}

export function toISODate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function todayISO(): string {
  return toISODate(new Date())
}

export function formatDate(iso: string | undefined, lang: LanguageCode = 'en', style: 'medium' | 'short' | 'long' = 'medium'): string {
  if (!iso) return ''
  const d = parseISODate(iso)
  if (!d) return iso
  try {
    return new Intl.DateTimeFormat(localeOf(lang), {
      day: 'numeric',
      month: style === 'long' ? 'long' : 'short',
      year: 'numeric',
    }).format(d)
  } catch {
    return iso
  }
}

export function formatDateTime(iso: string | undefined, lang: LanguageCode = 'en'): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  try {
    return new Intl.DateTimeFormat(localeOf(lang), {
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
    }).format(d)
  } catch {
    return d.toLocaleString()
  }
}

/** Whole days from today (local midnight) until the given YYYY-MM-DD date. Negative means overdue. */
export function daysUntil(iso: string | undefined): number | null {
  if (!iso) return null
  const target = parseISODate(iso)
  if (!target) return null
  const now = new Date()
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.round((target.getTime() - start.getTime()) / 86400000)
}

export function addDays(iso: string, days: number): string {
  const d = parseISODate(iso) ?? new Date()
  d.setDate(d.getDate() + days)
  return toISODate(d)
}

export function addMonths(iso: string, months: number): string {
  const d = parseISODate(iso) ?? new Date()
  const day = d.getDate()
  d.setDate(1)
  d.setMonth(d.getMonth() + months)
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  d.setDate(Math.min(day, last))
  return toISODate(d)
}

export function addYears(iso: string, years: number): string {
  const d = parseISODate(iso) ?? new Date()
  const day = d.getDate()
  d.setDate(1)
  d.setFullYear(d.getFullYear() + years)
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  d.setDate(Math.min(day, last))
  return toISODate(d)
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

export function parseAmountInput(raw: string): number | undefined {
  const cleaned = raw.replace(/[₹,\s]/g, '').replace(/rs\.?/i, '')
  if (!cleaned) return undefined
  const n = Number(cleaned)
  return Number.isFinite(n) ? n : undefined
}

export function maskCode(code: string): string {
  if (!code) return ''
  if (code.length <= 4) return code
  return `${'•'.repeat(Math.max(4, code.length - 4))}${code.slice(-4)}`
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n))
}
