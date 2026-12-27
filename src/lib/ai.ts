import type { AISettings, AIProvider, Category, RedFlag } from '@/types'
import { parseDateFlexible, parseReceipt, type ParsedItemDraft } from './parsers'
import { ruleById } from './redFlags'

export const PROVIDER_DEFAULT_MODELS: Record<AIProvider, string> = {
  gemini: 'gemini-2.5-flash',
  openai: 'gpt-4.1-mini',
  anthropic: 'claude-sonnet-4-5',
  custom: 'gpt-4o-mini',
}

export const PROVIDER_BASE_URLS: Record<AIProvider, string> = {
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  custom: '',
}

const AUTO_VISION_KEY = 'cw_tier2_auto_vision'

export function getAutoVisionEnabled(): boolean {
  try {
    return localStorage.getItem(AUTO_VISION_KEY) === '1'
  } catch {
    return false
  }
}

export function setAutoVisionEnabled(enabled: boolean): void {
  try {
    if (enabled) localStorage.setItem(AUTO_VISION_KEY, '1')
    else localStorage.removeItem(AUTO_VISION_KEY)
  } catch {
    // ignore storage failures
  }
}

function effectiveModel(ai: AISettings): string {
  return ai.model.trim() || PROVIDER_DEFAULT_MODELS[ai.provider]
}

async function describeError(res: Response): Promise<string> {
  let detail = ''
  try {
    const json = await res.json()
    detail = json?.error?.message ?? json?.message ?? ''
  } catch {
    try {
      detail = await res.text()
    } catch {
      detail = ''
    }
  }
  const short = detail ? detail.slice(0, 120) : res.statusText
  return `${res.status} ${short}`.trim()
}

async function callCloudAI(ai: AISettings, prompt: string, maxTokens: number): Promise<string> {
  if (!ai.apiKey.trim()) throw new Error('Missing API key')
  const model = effectiveModel(ai)

  if (ai.provider === 'gemini') {
    const base = (ai.baseUrl.trim() || PROVIDER_BASE_URLS.gemini).replace(/\/$/, '')
    const res = await fetch(`${base}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(ai.apiKey.trim())}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: maxTokens } }),
    })
    if (!res.ok) throw new Error(await describeError(res))
    const json = await res.json()
    const text = json?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? '').join('') ?? ''
    if (!text) throw new Error('Empty response')
    return text.trim()
  }

  if (ai.provider === 'anthropic') {
    const base = (ai.baseUrl.trim() || PROVIDER_BASE_URLS.anthropic).replace(/\/$/, '')
    const res = await fetch(`${base}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': ai.apiKey.trim(),
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({ model, max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] }),
    })
    if (!res.ok) throw new Error(await describeError(res))
    const json = await res.json()
    const text = (json?.content ?? []).map((c: { text?: string }) => c.text ?? '').join('')
    if (!text) throw new Error('Empty response')
    return text.trim()
  }

  const base = (ai.baseUrl.trim() || PROVIDER_BASE_URLS[ai.provider] || PROVIDER_BASE_URLS.openai).replace(/\/$/, '')
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ai.apiKey.trim()}` },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      messages: [
        { role: 'system', content: 'You explain consumer bills and warranty fine print for Indian households in simple, warm language.' },
        { role: 'user', content: prompt },
      ],
    }),
  })
  if (!res.ok) throw new Error(await describeError(res))
  const json = await res.json()
  const text = json?.choices?.[0]?.message?.content ?? ''
  if (!text) throw new Error('Empty response')
  return String(text).trim()
}

async function fileToVisionJpeg(blob: Blob): Promise<{ dataUrl: string; base64: string }> {
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' }).catch(async () => {
    const url = URL.createObjectURL(blob)
    try {
      const img = new Image()
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve()
        img.onerror = () => reject(new Error('Could not read image'))
        img.src = url
      })
      return img
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 2000)
    }
  })

  const w0 = 'width' in bitmap ? bitmap.width : 1000
  const h0 = 'height' in bitmap ? bitmap.height : 1000
  const maxSide = 1800
  const scale = Math.min(1, maxSide / Math.max(w0, h0))
  const width = Math.max(1, Math.round(w0 * scale))
  const height = Math.max(1, Math.round(h0 * scale))

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(bitmap as CanvasImageSource, 0, 0, width, height)

  const dataUrl = canvas.toDataURL('image/jpeg', 0.9)
  const base64 = dataUrl.split(',')[1] ?? ''
  if (!base64) throw new Error('Could not encode image')
  return { dataUrl, base64 }
}

async function callCloudVision(ai: AISettings, files: Blob[], prompt: string, maxTokens: number): Promise<string> {
  if (!ai.apiKey.trim()) throw new Error('Missing API key')
  const model = effectiveModel(ai)
  const encoded = await Promise.all(files.slice(0, 3).map((f) => fileToVisionJpeg(f)))

  if (ai.provider === 'gemini') {
    const base = (ai.baseUrl.trim() || PROVIDER_BASE_URLS.gemini).replace(/\/$/, '')
    const parts: Array<Record<string, unknown>> = [{ text: prompt }]
    for (const img of encoded) {
      parts.push({ inline_data: { mime_type: 'image/jpeg', data: img.base64 } })
    }
    const res = await fetch(`${base}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(ai.apiKey.trim())}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { maxOutputTokens: maxTokens },
      }),
    })
    if (!res.ok) throw new Error(await describeError(res))
    const json = await res.json()
    const text = json?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? '').join('') ?? ''
    if (!text) throw new Error('Empty response')
    return text.trim()
  }

  if (ai.provider === 'anthropic') {
    const base = (ai.baseUrl.trim() || PROVIDER_BASE_URLS.anthropic).replace(/\/$/, '')
    const content: Array<Record<string, unknown>> = encoded.map((img) => ({
      type: 'image',
      source: { type: 'base64', media_type: 'image/jpeg', data: img.base64 },
    }))
    content.push({ type: 'text', text: prompt })
    const res = await fetch(`${base}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': ai.apiKey.trim(),
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        messages: [{ role: 'user', content }],
      }),
    })
    if (!res.ok) throw new Error(await describeError(res))
    const json = await res.json()
    const text = (json?.content ?? []).map((c: { text?: string }) => c.text ?? '').join('')
    if (!text) throw new Error('Empty response')
    return text.trim()
  }

  const base = (ai.baseUrl.trim() || PROVIDER_BASE_URLS[ai.provider] || PROVIDER_BASE_URLS.openai).replace(/\/$/, '')
  const content: Array<Record<string, unknown>> = [{ type: 'text', text: prompt }]
  for (const img of encoded) {
    content.push({ type: 'image_url', image_url: { url: img.dataUrl } })
  }
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ai.apiKey.trim()}` },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      messages: [{ role: 'user', content }],
    }),
  })
  if (!res.ok) throw new Error(await describeError(res))
  const json = await res.json()
  const text = json?.choices?.[0]?.message?.content ?? ''
  if (!text) throw new Error('Empty response')
  return String(text).trim()
}

export async function extractTextFromImageWithAI(ai: AISettings, file: Blob): Promise<string> {
  const prompt =
    'Transcribe ALL text from this Indian bill, receipt, or warranty image accurately, including handwritten text, rupee amounts (use ₹), dates, product names, store/dealer names, serial/chassis numbers, and fine print terms. Output ONLY the plain transcribed text line by line.'
  return callCloudVision(ai, [file], prompt, 900)
}

const VALID_CATEGORIES: Category[] = [
  'warranty',
  'subscription',
  'return',
  'giftcard',
  'insurance',
  'amc',
  'medicine',
  'renewal',
]

const VALID_RULE_IDS = [
  'no_return',
  'short_return',
  'auto_renew',
  'trial_trap',
  'cancel_notice',
  'warranty_damage',
  'unauthorized_repair',
  'registration_window',
  'original_box',
  'restocking_fee',
  'hidden_charges',
  'short_gift_expiry',
] as const

function cleanStr(val: unknown, maxLen = 64): string | undefined {
  if (typeof val !== 'string') return undefined
  const s = val.replace(/\s+/g, ' ').trim()
  if (!s || /^(null|none|n\/a|na|unknown|not\s+found|-)$/i.test(s)) return undefined
  return s.slice(0, maxLen)
}

/**
 * Tier 2 (BYOK) Direct Structured Vision Extraction:
 * Reads handwritten bills, thermal receipts, and multi-page invoices directly from the pixels,
 * returning both a clean full transcription and validated structured fields + red flags.
 */
export async function extractStructuredReceiptWithAI(
  ai: AISettings,
  fileOrFiles: Blob | Blob[],
): Promise<{ draft: ParsedItemDraft; text: string }> {
  const files = Array.isArray(fileOrFiles) ? fileOrFiles : [fileOrFiles]
  const prompt = `Read this Indian bill, receipt, warranty card, or invoice image (including any handwriting or Hindi/regional text).
Return ONLY valid JSON with these exact keys (no markdown fences, no commentary):
{
  "transcribedText": "complete line-by-line transcription of all visible text",
  "title": "short product or service name (without generic words like Invoice/Receipt)",
  "category": one of "warranty" | "subscription" | "return" | "giftcard" | "insurance" | "amc" | "medicine" | "renewal",
  "brand": string or null,
  "store": "shop, seller, or dealer name" or null,
  "amount": final payable grand total number (not GST/subtotal/monthly add-on) or null,
  "purchaseDate": "YYYY-MM-DD" or null,
  "expiryDate": "YYYY-MM-DD" (compute purchaseDate + warranty duration if stated) or null,
  "serial": "serial / IMEI / chassis / policy / voucher number" or null,
  "supportPhone": string or null,
  "supportEmail": string or null,
  "notes": "any extra useful details like invoice no, engine/reg no, or add-on terms" or null,
  "redFlags": [{"ruleId": string, "excerpt": "exact clause from the bill"}]
}

Rules:
- Read Indian dates as DD/MM/YYYY before converting to YYYY-MM-DD.
- Only include redFlags whose ruleId is in: ${VALID_RULE_IDS.join(', ')}.
- Never invent values that are not in the image; use null when absent.`

  const raw = await callCloudVision(ai, files, prompt, 1200)
  const match = /\{[\s\S]*\}/.exec(raw)
  if (!match) {
    // Fallback if model returned plain transcription instead of JSON
    return { draft: parseReceipt(raw, ''), text: raw.trim() }
  }

  let json: Record<string, unknown>
  try {
    json = JSON.parse(match[0]) as Record<string, unknown>
  } catch {
    return { draft: parseReceipt(raw, ''), text: raw.trim() }
  }

  const transcribed =
    typeof json.transcribedText === 'string' && json.transcribedText.trim().length > 0
      ? json.transcribedText.trim()
      : raw.trim()

  const base = parseReceipt(transcribed, '')
  const merged: ParsedItemDraft = { ...base, ocrText: transcribed, redFlags: [...base.redFlags] }

  const title = cleanStr(json.title, 54)
  if (title) merged.title = title

  if (typeof json.category === 'string' && VALID_CATEGORIES.includes(json.category as Category)) {
    merged.category = json.category as Category
  }

  const brand = cleanStr(json.brand, 40)
  if (brand) merged.brand = brand

  const store = cleanStr(json.store, 54)
  if (store) merged.store = store

  if (typeof json.amount === 'number' || typeof json.amount === 'string') {
    const n = Number(String(json.amount).replace(/[₹,\s]/g, ''))
    if (Number.isFinite(n) && n > 0 && n < 50000000) {
      merged.amount = Math.round(n * 100) / 100
    }
  }

  if (typeof json.purchaseDate === 'string') {
    const iso = parseDateFlexible(json.purchaseDate)
    if (iso) merged.purchaseDate = iso
  }

  if (typeof json.expiryDate === 'string') {
    const iso = parseDateFlexible(json.expiryDate)
    if (iso) merged.expiryDate = iso
  }

  const serial = cleanStr(json.serial, 36)
  if (serial) merged.serial = serial

  const supportPhone = cleanStr(json.supportPhone, 24)
  if (supportPhone) merged.supportPhone = supportPhone

  const supportEmail = cleanStr(json.supportEmail, 60)
  if (supportEmail && supportEmail.includes('@')) merged.supportEmail = supportEmail

  const notes = cleanStr(json.notes, 200)
  if (notes) merged.notes = notes

  if (Array.isArray(json.redFlags)) {
    for (const entry of json.redFlags) {
      if (!entry || typeof entry !== 'object') continue
      const obj = entry as Record<string, unknown>
      const ruleId = typeof obj.ruleId === 'string' ? obj.ruleId.trim() : ''
      const rule = ruleById(ruleId)
      if (!rule) continue
      if (merged.redFlags.some((f) => f.ruleId === rule.id)) continue
      const excerpt = cleanStr(obj.excerpt, 170) ?? rule.titles.en
      const flag: RedFlag = { ruleId: rule.id, severity: rule.severity, excerpt }
      merged.redFlags.push(flag)
    }
    merged.redFlags.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'high' ? -1 : 1))
  }

  return { draft: merged, text: transcribed }
}

export async function testAIConnection(ai: AISettings): Promise<{ ok: boolean; error?: string }> {
  try {
    await callCloudAI(ai, 'Reply with the single word OK.', 8)
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Unknown error' }
  }
}

export async function analyzeRedFlagsWithAI(ai: AISettings, text: string, languageName: string): Promise<string> {
  const clipped = text.slice(0, 9000)
  const prompt = `Read the bill or warranty text below and find clauses that can cost an ordinary Indian household money: short return windows, auto-renewal or UPI mandate traps, warranty exclusions, registration deadlines, fees and short gift card validity. Reply in ${languageName} with 3 to 6 short bullet points. Each bullet should say what the clause means in everyday words and what the person should do. Do not use markdown headings. Text:\n\n${clipped}`
  return callCloudAI(ai, prompt, 420)
}
