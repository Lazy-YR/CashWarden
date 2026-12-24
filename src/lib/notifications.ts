import { registerPlugin } from '@capacitor/core'
import type { Item, LanguageCode } from '@/types'
import { daysUntil, parseISODate } from './format'
import { translate } from './i18n'
import { isNativePlatform } from './capacitorBridge'

interface LocalNotificationsPlugin {
  requestPermissions(): Promise<{ display: string }>
  cancel(options: { notifications: Array<{ id: number }> }): Promise<void>
  getPending(): Promise<{ notifications: Array<{ id: number }> }>
  schedule(options: {
    notifications: Array<{
      id: number
      title: string
      body: string
      schedule: { at: Date; allowWhileIdle?: boolean }
      smallIcon?: string
      iconColor?: string
    }>
  }): Promise<void>
}

const LocalNotifications = registerPlugin<LocalNotificationsPlugin>('LocalNotifications')

export function notificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window
}

export function notificationPermission(): NotificationPermission | 'unsupported' {
  if (!notificationsSupported()) return 'unsupported'
  return Notification.permission
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (!notificationsSupported()) return false
  try {
    if (Notification.permission === 'granted') return true
    if (Notification.permission === 'denied') return false
    const result = await Notification.requestPermission()
    return result === 'granted'
  } catch {
    return false
  }
}

export function itemLeadDays(item: Item): number {
  if (typeof item.reminderLeadDays === 'number' && item.reminderLeadDays >= 0) return item.reminderLeadDays
  const defaults: Record<string, number> = {
    warranty: 30,
    subscription: 2,
    return: 1,
    giftcard: 14,
    insurance: 30,
    amc: 30,
    medicine: 30,
    renewal: 7,
  }
  return defaults[item.category] ?? 7
}

export function reminderBody(item: Item, lang: LanguageCode): string | null {
  const days = daysUntil(item.expiryDate)
  if (days === null) return null
  if (days < 0) return translate(lang, 'notif_overdue', { title: item.title, n: Math.abs(days) })
  if (days === 0) return translate(lang, 'notif_today', { title: item.title })
  return translate(lang, 'notif_due', { title: item.title, n: days })
}

/**
 * Reminders that are due for the in-app Reminder Inbox: active items whose deadline
 * has entered their reminder lead window and that have not been dismissed for this date.
 */
export function activeReminders(items: Item[]): Item[] {
  return items
    .filter((item) => {
      if (item.status !== 'active' || !item.expiryDate) return false
      if (item.reminderDismissedFor === item.expiryDate) return false
      const days = daysUntil(item.expiryDate)
      if (days === null) return false
      return days <= itemLeadDays(item)
    })
    .sort((a, b) => (daysUntil(a.expiryDate) ?? 0) - (daysUntil(b.expiryDate) ?? 0))
}

/**
 * Shows a browser notification for items that entered their reminder window.
 * Returns the item ids that were shown so the caller can store reminderFiredFor.
 */
export function fireBrowserReminders(items: Item[], lang: LanguageCode): string[] {
  if (!notificationsSupported() || Notification.permission !== 'granted') return []
  const fired: string[] = []
  for (const item of items) {
    if (item.status !== 'active' || !item.expiryDate) continue
    if (item.reminderFiredFor === item.expiryDate) continue
    const days = daysUntil(item.expiryDate)
    if (days === null || days < 0 || days > itemLeadDays(item)) continue
    const body = reminderBody(item, lang)
    if (!body) continue
    try {
      new Notification(translate(lang, 'notif_title'), {
        body,
        tag: `cashwarden-${item.id}-${item.expiryDate}`,
        icon: '/icons/icon-192.png',
      })
      fired.push(item.id)
    } catch {
      // Some browsers only allow notifications from a service worker
    }
  }
  return fired
}

function numericId(text: string): number {
  let hash = 0
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) | 0
  return Math.abs(hash) % 2147483000
}

/** Native Android local-notification scheduling. No-op in the browser. */
export async function scheduleNativeReminders(items: Item[], lang: LanguageCode): Promise<void> {
  if (!isNativePlatform()) return
  try {
    const perm = await LocalNotifications.requestPermissions()
    if (perm.display !== 'granted') return
    const pending = await LocalNotifications.getPending()
    if (pending.notifications?.length) {
      await LocalNotifications.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) })
    }
    const now = Date.now()
    const notifications: Parameters<LocalNotificationsPlugin['schedule']>[0]['notifications'] = []
    for (const item of items) {
      if (item.status !== 'active' || !item.expiryDate) continue
      const expiry = parseISODate(item.expiryDate)
      if (!expiry) continue
      expiry.setDate(expiry.getDate() - itemLeadDays(item))
      expiry.setHours(9, 0, 0, 0)
      if (expiry.getTime() <= now) continue
      const body = reminderBody(item, lang)
      if (!body) continue
      notifications.push({
        id: numericId(item.id),
        title: translate(lang, 'notif_title'),
        body,
        schedule: { at: expiry, allowWhileIdle: true },
        smallIcon: 'ic_stat_icon_config_sample',
        iconColor: '#C8A24A',
      })
    }
    if (notifications.length) await LocalNotifications.schedule({ notifications })
  } catch {
    // Native plugin not installed in this build, browser reminders still work
  }
}

export interface BackgroundBackupPlugin {
  schedule?: (options: { frequency: string }) => Promise<void>
}

/** Hooks a Capacitor background runner when present. The foreground scheduler always covers the rest. */
export async function scheduleNativeBackgroundBackup(frequency: string): Promise<void> {
  if (!isNativePlatform()) return
  try {
    const runner = registerPlugin<BackgroundBackupPlugin>('BackgroundRunner')
    if (typeof runner.schedule === 'function') await runner.schedule({ frequency })
  } catch {
    // plugin not installed, foreground scheduler still runs
  }
}
