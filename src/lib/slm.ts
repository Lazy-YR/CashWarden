/**
 * Tier 2 on-device SLM adapter built on WebLLM.
 *
 * The library and model weights are fetched on first use and cached by the browser and WebGPU engine.
 * If the device does not expose WebGPU or has less than 6 GB of memory, callers fall back to Tier 1.
 */

export interface SlmSupport {
  supported: boolean
  reason?: 'no_webgpu' | 'no_adapter' | 'low_ram'
  gpu?: string
  ramGb?: number
}

interface ProgressUpdate {
  text: string
  progress: number
}

type ProgressCallback = (update: ProgressUpdate) => void

interface MlcEngine {
  chat: {
    completions: {
      create(options: {
        messages: Array<{ role: string; content: string }>
        temperature?: number
        max_tokens?: number
      }): Promise<{ choices: Array<{ message: { content: string } }> }>
    }
  }
  unload?: () => Promise<void>
}

export const SLM_MODEL_ID = 'Llama-3.2-1B-Instruct-q4f16_1-MLC'
export const SLM_MODEL_LABEL = 'Llama 3.2 1B (4-bit)'
const WEBLLM_CDN = 'https://esm.sh/@mlc-ai/web-llm@0.2.79'

let engine: MlcEngine | null = null
let loadingPromise: Promise<MlcEngine> | null = null

export async function checkSlmSupport(): Promise<SlmSupport> {
  const nav = navigator as Navigator & { deviceMemory?: number; gpu?: { requestAdapter?: () => Promise<unknown> } }
  const ramGb = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : undefined
  if (typeof nav.gpu?.requestAdapter !== 'function') {
    return { supported: false, reason: 'no_webgpu', ramGb }
  }
  let adapter: unknown = null
  try {
    adapter = await nav.gpu.requestAdapter()
  } catch {
    adapter = null
  }
  if (!adapter) return { supported: false, reason: 'no_adapter', ramGb }
  const info = (adapter as { info?: { vendor?: string; architecture?: string; description?: string } }).info
  const gpu = [info?.vendor, info?.architecture].filter(Boolean).join(' ') || info?.description || 'WebGPU device'
  if (typeof ramGb === 'number' && ramGb < 6) {
    return { supported: false, reason: 'low_ram', gpu, ramGb }
  }
  return { supported: true, gpu, ramGb }
}

export function isSlmLoaded(): boolean {
  return engine !== null
}

export async function loadSlm(onProgress?: ProgressCallback): Promise<void> {
  if (engine) return
  if (!loadingPromise) {
    loadingPromise = (async () => {
      const mod = (await import(/* @vite-ignore */ WEBLLM_CDN)) as {
        CreateMLCEngine: (model: string, options: { initProgressCallback?: (p: ProgressUpdate) => void }) => Promise<MlcEngine>
      }
      const created = await mod.CreateMLCEngine(SLM_MODEL_ID, {
        initProgressCallback: (p) => onProgress?.({ text: p.text ?? '', progress: typeof p.progress === 'number' ? p.progress : 0 }),
      })
      engine = created
      return created
    })().catch((err) => {
      loadingPromise = null
      throw err
    })
  }
  await loadingPromise
}

export async function unloadSlm(): Promise<void> {
  try {
    await engine?.unload?.()
  } catch {
    // ignore
  }
  engine = null
  loadingPromise = null
}

export async function runSlm(prompt: string): Promise<string> {
  if (!engine) throw new Error('The on-device model is not loaded.')
  const result = await engine.chat.completions.create({
    messages: [
      {
        role: 'system',
        content: 'You are a calm, careful helper for Indian households. Explain bills, warranties and subscriptions in short, simple sentences.',
      },
      { role: 'user', content: prompt },
    ],
    temperature: 0.3,
    max_tokens: 320,
  })
  return result.choices[0]?.message?.content?.trim() ?? ''
}
