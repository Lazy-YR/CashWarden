import type { AISettings, AIProvider } from '@/types'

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

function effectiveModel(ai: AISettings): string {
  return ai.model.trim() || PROVIDER_DEFAULT_MODELS[ai.provider]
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

  // OpenAI and any OpenAI-compatible endpoint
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
