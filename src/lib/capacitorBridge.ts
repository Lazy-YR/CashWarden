import { Capacitor, registerPlugin } from '@capacitor/core'

export function isNativePlatform(): boolean {
  try {
    return Capacitor.isNativePlatform()
  } catch {
    return false
  }
}

interface SharePlugin {
  share(options: { title?: string; text?: string; url?: string; dialogTitle?: string }): Promise<{ activityType?: string }>
}

interface AppPlugin {
  getLaunchUrl(): Promise<{ url?: string }>
  minimizeApp(): Promise<void>
  addListener(eventName: 'appUrlOpen', listenerFunc: (event: { url: string }) => void): Promise<{ remove: () => void }>
  addListener(eventName: 'backButton', listenerFunc: (event: { canGoBack: boolean }) => void): Promise<{ remove: () => void }>
}

interface FilesystemPlugin {
  writeFile(options: { path: string; data: string; directory: string; encoding?: string }): Promise<{ uri: string }>
}

const Share = registerPlugin<SharePlugin>('Share')
const App = registerPlugin<AppPlugin>('App')
const Filesystem = registerPlugin<FilesystemPlugin>('Filesystem')

/** Shares text through the native share sheet, or the Web Share API when available. */
export async function shareText(title: string, text: string, url?: string): Promise<boolean> {
  try {
    if (isNativePlatform()) {
      await Share.share({ title, text, url, dialogTitle: title })
      return true
    }
    if (typeof navigator.share === 'function') {
      await navigator.share({ title, text, url })
      return true
    }
  } catch {
    return false
  }
  return false
}

export function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

/** Saves a blob on the device. Native builds write to the cache folder and open the share sheet. */
export async function saveFile(filename: string, blob: Blob): Promise<boolean> {
  if (isNativePlatform()) {
    try {
      const base64 = await blobToBase64(blob)
      const written = await Filesystem.writeFile({ path: filename, data: base64, directory: 'CACHE' })
      if (written?.uri) {
        try {
          await Share.share({ title: filename, url: written.uri })
          return true
        } catch {
          return true
        }
      }
    } catch {
      // fall through to the browser download path
    }
  }
  triggerBrowserDownload(blob, filename)
  return true
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result ?? '')
      resolve(result.includes(',') ? result.split(',')[1] : result)
    }
    reader.onerror = () => reject(reader.error ?? new Error('Could not read blob'))
    reader.readAsDataURL(blob)
  })
}

export function base64ToUint8Array(b64: string): Uint8Array {
  const binary = atob(b64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

/** Reads text shared into CashWarden from Android share intents or the web share target. */
export async function readSharedText(): Promise<{ text: string; title?: string } | null> {
  try {
    if (isNativePlatform()) {
      const launch = await App.getLaunchUrl()
      if (launch?.url) {
        const parsed = parseSharedUrl(launch.url)
        if (parsed) return parsed
      }
      return null
    }
    return parseSharedUrl(window.location.href)
  } catch {
    return null
  }
}

export async function onNativeShareIntent(callback: (shared: { text: string; title?: string }) => void): Promise<() => void> {
  if (!isNativePlatform()) return () => undefined
  try {
    const handle = await App.addListener('appUrlOpen', ({ url }) => {
      const parsed = parseSharedUrl(url)
      if (parsed) callback(parsed)
    })
    return () => handle.remove()
  } catch {
    return () => undefined
  }
}

/** Intercepts the Android swipe-back gesture and hardware back button. */
export async function onNativeBackButton(callback: () => void): Promise<() => void> {
  if (!isNativePlatform()) return () => undefined
  try {
    const handle = await App.addListener('backButton', () => callback())
    return () => handle.remove()
  } catch {
    return () => undefined
  }
}

/** Minimizes the Android app instead of closing it. */
export async function minimizeNativeApp(): Promise<void> {
  if (!isNativePlatform()) return
  try {
    await App.minimizeApp()
  } catch {
    // ignore
  }
}

function parseSharedUrl(url: string): { text: string; title?: string } | null {
  try {
    const parsed = new URL(url)
    const text = parsed.searchParams.get('text') ?? parsed.searchParams.get('share_text') ?? ''
    const title = parsed.searchParams.get('title') ?? undefined
    const sharedUrl = parsed.searchParams.get('url') ?? ''
    const combined = [title, text, sharedUrl].filter(Boolean).join('\n').trim()
    return combined ? { text: combined, title } : null
  } catch {
    return null
  }
}

export function clearSharedParams(): void {
  try {
    const url = new URL(window.location.href)
    const keys = ['text', 'title', 'url', 'share']
    let changed = false
    for (const key of keys) {
      if (url.searchParams.has(key)) {
        url.searchParams.delete(key)
        changed = true
      }
    }
    if (changed) window.history.replaceState(null, '', url.pathname + (url.hash || ''))
  } catch {
    // ignore
  }
}
