import type { GuardAlert, Transaction } from '@/types'
import { randomId } from './crypto'

const NOISE_WORDS = new Set([
  'pvt', 'ltd', 'limited', 'private', 'india', 'indian', 'services', 'service', 'online', 'payment', 'payments', 'upi',
  'pos', 'neft', 'imps', 'ach', 'the', 'and', 'for', 'from', 'to', 'by', 'of', 'a', 'an', 'llp', 'inc', 'co', 'com',
  'retail', 'store', 'stores', 'enterprises', 'traders', 'technologies', 'technology', 'solutions',
])

export function normalizeMerchant(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !NOISE_WORDS.has(w) && !/^\d+$/.test(w))
  if (!cleaned.length) return name.toLowerCase().trim() || 'unknown'
  return cleaned.slice(0, 2).join(' ')
}

function dayDiff(a: string, b: string): number {
  const da = new Date(a + 'T00:00:00')
  const db = new Date(b + 'T00:00:00')
  return Math.abs(da.getTime() - db.getTime()) / 86400000
}

function monthKey(date: string): string {
  return date.slice(0, 7)
}

function alertKey(a: Pick<GuardAlert, 'kind' | 'merchant' | 'amount' | 'dates'>): string {
  return `${a.kind}|${normalizeMerchant(a.merchant)}|${a.amount}|${[...a.dates].sort().join(',')}`
}

/**
 * Compares newly imported transactions with the profile's full transaction list and
 * produces duplicate, repeated-in-cycle and abnormal-spike alerts. Alerts are deduplicated
 * against the ones already stored for the profile.
 */
export function detectAlerts(allTxs: Transaction[], existing: GuardAlert[], newTxIds?: Set<string>): GuardAlert[] {
  const debits = allTxs
    .filter((t) => t.type === 'debit' && t.amount > 0)
    .sort((a, b) => a.date.localeCompare(b.date))
  const fresh: GuardAlert[] = []
  const knownKeys = new Set(existing.map(alertKey))
  const push = (alert: GuardAlert) => {
    const key = alertKey(alert)
    if (knownKeys.has(key)) return
    knownKeys.add(key)
    fresh.push(alert)
  }

  // 1. Duplicate charges: same merchant + same amount within 48 hours.
  for (let i = 0; i < debits.length; i++) {
    const a = debits[i]
    if (newTxIds && !newTxIds.has(a.id)) continue
    for (let j = i + 1; j < debits.length; j++) {
      const b = debits[j]
      if (b.date > a.date) {
        const gap = dayDiff(a.date, b.date)
        if (gap > 48) break
      }
      const gap = dayDiff(a.date, b.date)
      if (gap < 0 || gap > 2) continue
      if (gap === 0 && a.id === b.id) continue
      if (normalizeMerchant(a.merchant) !== normalizeMerchant(b.merchant)) continue
      if (Math.abs(a.amount - b.amount) > 0.01) continue
      push({
        id: randomId(),
        kind: 'duplicate',
        merchant: a.merchant,
        amount: a.amount,
        dates: [a.date, b.date].sort(),
        status: 'open',
        createdAt: new Date().toISOString(),
        sourceName: a.sourceName ?? b.sourceName,
      })
    }
  }

  // 2. Same charge repeated more than twice in a calendar month.
  const monthGroups = new Map<string, Transaction[]>()
  for (const t of debits) {
    const key = `${monthKey(t.date)}|${normalizeMerchant(t.merchant)}|${t.amount.toFixed(2)}`
    const list = monthGroups.get(key) ?? []
    list.push(t)
    monthGroups.set(key, list)
  }
  for (const list of monthGroups.values()) {
    if (list.length < 3) continue
    if (newTxIds && !list.some((t) => newTxIds.has(t.id))) continue
    push({
      id: randomId(),
      kind: 'repeat',
      merchant: list[0].merchant,
      amount: list[0].amount,
      dates: list.map((t) => t.date),
      count: list.length,
      status: 'open',
      createdAt: new Date().toISOString(),
      sourceName: list[0].sourceName,
    })
  }

  // 3. Abnormal spikes: latest bill more than 20% above the user's own average for that biller.
  const byMerchant = new Map<string, Transaction[]>()
  for (const t of debits) {
    const key = normalizeMerchant(t.merchant)
    const list = byMerchant.get(key) ?? []
    list.push(t)
    byMerchant.set(key, list)
  }
  for (const list of byMerchant.values()) {
    if (list.length < 3) continue
    const sorted = [...list].sort((a, b) => b.date.localeCompare(a.date))
    const latest = sorted[0]
    if (newTxIds && !newTxIds.has(latest.id)) continue
    const history = sorted.slice(1)
    const avg = history.reduce((sum, t) => sum + t.amount, 0) / history.length
    if (avg <= 0) continue
    const percent = ((latest.amount - avg) / avg) * 100
    if (percent > 20 && latest.amount - avg >= 10) {
      push({
        id: randomId(),
        kind: 'spike',
        merchant: latest.merchant,
        amount: latest.amount,
        avgAmount: Math.round(avg * 100) / 100,
        percent: Math.round(percent),
        dates: [latest.date, ...history.map((h) => h.date)].sort().reverse(),
        status: 'open',
        createdAt: new Date().toISOString(),
        sourceName: latest.sourceName,
      })
    }
  }

  return fresh
}

export function sortAlerts(alerts: GuardAlert[]): GuardAlert[] {
  return [...alerts].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'open' ? -1 : 1
    return b.createdAt.localeCompare(a.createdAt)
  })
}
