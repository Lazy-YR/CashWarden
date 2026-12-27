/**
 * Legacy compatibility shim after unifying CashWarden into a crash-free 2-Tier architecture:
 * - Tier 1: Built-in offline engine (Google ML Kit OCR + Indian parser + offline assistant)
 * - Tier 2: Optional Bring-Your-Own-Key (BYOK) Cloud AI (text + Vision)
 *
 * Keeps zero heavy AI/WebGPU dependencies and cleans up any leftover browser model caches.
 */

export interface SlmSupport {
  supported: boolean
  reason?: 'no_webgpu' | 'no_adapter' | 'low_ram'
  gpu?: string
  ramGb?: number
}

export const SLM_MODEL_ID = ''
export const SLM_MODEL_LABEL = 'Disabled (2-Tier mode)'

/** Removes any leftover WebLLM or Transformers.js cache entries from earlier builds. */
export async function purgeLegacyModelCaches(): Promise<void> {
  if (typeof caches !== 'undefined') {
    try {
      const names = await caches.keys()
      for (const name of names) {
        if (/webllm|mlc|transformers/i.test(name)) {
          await caches.delete(name)
        }
      }
    } catch {
      // ignore cache cleanup failures
    }
  }
  try {
    localStorage.removeItem('cw_tier2_installed_model')
    localStorage.removeItem('cw_tier2_backend')
  } catch {
    // ignore storage failures
  }
}

export async function checkSlmSupport(): Promise<SlmSupport> {
  return { supported: false, reason: 'no_webgpu' }
}

export function isSlmLoaded(): boolean {
  return false
}

export async function loadSlm(): Promise<void> {
  throw new Error('Local WebView LLM has been replaced by the unified Tier 1 offline engine.')
}

export async function unloadSlm(): Promise<void> {
  await purgeLegacyModelCaches()
}

export async function runSlm(): Promise<string> {
  throw new Error('Local WebView LLM is disabled.')
}
