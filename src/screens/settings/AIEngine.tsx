import { useEffect, useState } from 'react'
import { CheckCircle2, ChevronDown, Cloud, Cpu, Eye, EyeOff, RefreshCw, Trash2 } from 'lucide-react'
import { DEFAULT_AI, type AISettings, type AIProvider } from '@/types'
import {
  getAutoVisionEnabled,
  PROVIDER_BASE_URLS,
  PROVIDER_DEFAULT_MODELS,
  setAutoVisionEnabled,
  testAIConnection,
} from '@/lib/ai'
import { purgeLegacyModelCaches } from '@/lib/slm'
import { cn } from '@/lib/format'
import { useApp } from '@/state/AppContext'
import { Button, Card, Field, inputCls, OverlayScreen, SubHeader } from '@/components/ui'

const PROVIDERS: Array<{ value: AIProvider; label: string }> = [
  { value: 'gemini', label: 'Google Gemini' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'custom', label: 'Custom OpenAI-compatible' },
]

const TIER1_FEATURES = [
  'Native Google ML Kit Document Scanner with auto edge detection & perspective flattening',
  'Offline ML Kit OCR for English & Hindi/Devanagari bills, receipts, and multi-page PDFs',
  'Local shadow-removal illumination filter for faint thermal & pencil bills',
  'Localized fine-print red-flag detection & offline action checklists',
  'Instant offline warranty Claim Kit and Guard billing dispute message drafter',
]

export function AIEngine({ onClose }: { onClose: () => void }) {
  const { t, data, saveAISettings, toast } = useApp()

  const [ai, setAi] = useState<AISettings>({ ...DEFAULT_AI, ...data.ai })
  const [advancedOpen, setAdvancedOpen] = useState(Boolean(data.ai.apiKey.trim()))
  const [autoVision, setAutoVision] = useState(getAutoVisionEnabled())
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; error?: string } | null>(null)
  const [savingKey, setSavingKey] = useState(false)
  const [showKey, setShowKey] = useState(false)

  useEffect(() => {
    void purgeLegacyModelCaches()
  }, [])

  const hasCloudKey = data.ai.apiKey.trim().length > 0

  const toggleAutoVision = () => {
    const next = !autoVision
    setAutoVision(next)
    setAutoVisionEnabled(next)
    toast(next ? 'Auto-Vision enabled for scanned photos' : 'Auto-Vision turned off')
  }

  const runTest = async () => {
    setTesting(true)
    setTestResult(null)
    const result = await testAIConnection(ai)
    setTestResult(result)
    setTesting(false)
    if (result.ok) toast(t('tier3_ok'))
    else toast(t('tier3_fail', { error: result.error ?? 'error' }), 'error')
  }

  const saveKey = async () => {
    setSavingKey(true)
    try {
      await saveAISettings(ai)
      toast(t('tier3_saved'))
    } catch (err) {
      console.error('[v0] Saving AI settings failed', err)
      toast(t('process_failed'), 'error')
    } finally {
      setSavingKey(false)
    }
  }

  const clearKey = async () => {
    const cleared: AISettings = { ...DEFAULT_AI, provider: ai.provider }
    setAi(cleared)
    setTestResult(null)
    setAutoVision(false)
    setAutoVisionEnabled(false)
    await saveAISettings(cleared)
    toast(t('done'))
  }

  return (
    <OverlayScreen>
      <SubHeader title={t('ai_title')} onBack={onClose} />
      <div className="screen-scroll px-5 pb-10">
        <p className="text-pretty text-[0.8125rem] leading-relaxed text-muted">{t('ai_intro')}</p>

        {/* Tier 1: Always-on Built-in On-Device Engine */}
        <Card className="mt-4 p-4">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-success-soft text-success">
              <Cpu className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[0.9375rem] font-bold leading-snug text-fg">Tier 1 · Built-in On-Device Engine</h2>
                <span className="inline-flex shrink-0 rounded-full bg-success-soft px-2.5 py-1 text-[0.6875rem] font-bold text-success">
                  {t('tier1_badge')}
                </span>
              </div>
              <p className="mt-2 text-pretty text-[0.8125rem] leading-relaxed text-fg-soft">
                Runs 100% offline on every phone with zero extra downloads and zero data leaving your device.
              </p>
              <ul className="mt-3 space-y-1.5">
                {TIER1_FEATURES.map((feat) => (
                  <li key={feat} className="flex items-start gap-2 text-[0.78125rem] leading-snug text-fg-soft">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Card>

        {/* Tier 2: Optional Bring-Your-Own-Key Cloud AI (Direct Structured Vision + Fine-Print Analysis) */}
        <Card className="mt-3 overflow-hidden p-0">
          <button
            type="button"
            onClick={() => setAdvancedOpen((v) => !v)}
            aria-expanded={advancedOpen}
            className="flex w-full items-center gap-3 p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-warn-soft text-warn">
              <Cloud className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-[0.9375rem] font-bold leading-snug text-fg">Tier 2 · Cloud Vision &amp; AI (BYOK)</span>
                <span className="inline-flex shrink-0 rounded-full border border-border bg-bg px-2.5 py-1 text-[0.6875rem] font-bold text-muted">
                  Optional
                </span>
                {hasCloudKey ? (
                  <span className="inline-flex shrink-0 rounded-full bg-success-soft px-2.5 py-1 text-[0.6875rem] font-bold text-success">
                    Connected
                  </span>
                ) : null}
              </span>
              <span className="mt-1 block text-[0.78125rem] leading-snug text-muted">
                Connect your own Gemini, OpenAI, or Anthropic key for accurate reading of handwritten bills and deep fine-print checks.
              </span>
            </span>
            <ChevronDown className={cn('h-5 w-5 shrink-0 text-muted transition-transform', advancedOpen ? 'rotate-180' : '')} />
          </button>

          {advancedOpen ? (
            <div className="border-t border-border px-4 pb-4 pt-4">
              <p className="rounded-2xl bg-warn-soft px-3.5 py-3 text-pretty text-[0.78125rem] leading-relaxed text-warn">{t('tier3_notice')}</p>

              <div className="mt-4 space-y-3.5">
                <Field label={t('tier3_provider')}>
                  <select
                    className={inputCls}
                    value={ai.provider}
                    onChange={(e) => {
                      const provider = e.target.value as AIProvider
                      setAi({ ...ai, provider, model: '', baseUrl: '' })
                      setTestResult(null)
                    }}
                  >
                    {PROVIDERS.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label={t('tier3_key')}>
                  <div className="relative">
                    <input
                      className={`${inputCls} pr-12`}
                      type={showKey ? 'text' : 'password'}
                      value={ai.apiKey}
                      onChange={(e) => setAi({ ...ai, apiKey: e.target.value })}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="••••••••"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((v) => !v)}
                      aria-label={showKey ? t('close') : t('view')}
                      className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </Field>

                <Field label={t('tier3_model')}>
                  <input
                    className={inputCls}
                    value={ai.model}
                    onChange={(e) => setAi({ ...ai, model: e.target.value })}
                    placeholder={PROVIDER_DEFAULT_MODELS[ai.provider]}
                    autoComplete="off"
                    spellCheck={false}
                  />
                </Field>

                <Field label={t('tier3_url')}>
                  <input
                    className={inputCls}
                    value={ai.baseUrl}
                    onChange={(e) => setAi({ ...ai, baseUrl: e.target.value })}
                    placeholder={PROVIDER_BASE_URLS[ai.provider] || 'https://your-provider.example/v1'}
                    autoComplete="off"
                    spellCheck={false}
                    inputMode="url"
                  />
                </Field>
              </div>

              {hasCloudKey ? (
                <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-border bg-bg px-3.5 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[0.8125rem] font-bold text-fg">Auto-use Vision on photos</p>
                    <p className="mt-0.5 text-[0.75rem] leading-snug text-muted">
                      Reads handwritten bills automatically when online; falls back to offline Tier 1 in Airplane Mode.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoVision}
                    onClick={toggleAutoVision}
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                      autoVision ? 'bg-accent' : 'bg-border'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                        autoVision ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              ) : null}

              {testResult ? (
                <p className={`mt-3 text-[0.8125rem] font-semibold ${testResult.ok ? 'text-success' : 'text-danger'}`} role="status">
                  {testResult.ok ? t('tier3_ok') : t('tier3_fail', { error: testResult.error ?? 'error' })}
                </p>
              ) : null}

              <div className="mt-4 flex flex-col gap-2">
                <Button className="w-full" onClick={() => void saveKey()} disabled={savingKey}>
                  {savingKey ? <RefreshCw className="h-4 w-4 animate-cw-spin" /> : null}
                  {t('tier3_save')}
                </Button>
                <Button variant="outline" className="w-full" onClick={() => void runTest()} disabled={testing || !ai.apiKey.trim()}>
                  {testing ? <RefreshCw className="h-4 w-4 animate-cw-spin" /> : null}
                  {testing ? t('tier3_testing') : t('tier3_test')}
                </Button>
                {hasCloudKey ? (
                  <Button variant="ghost" className="w-full text-danger" onClick={() => void clearKey()}>
                    <Trash2 className="h-4 w-4" />
                    {t('tier3_clear')}
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}
        </Card>
      </div>
    </OverlayScreen>
  )
}
