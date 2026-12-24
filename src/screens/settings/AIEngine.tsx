import { useState } from 'react'
import { ChevronDown, Cloud, Cpu, Download, Eye, EyeOff, RefreshCw, Trash2 } from 'lucide-react'
import { DEFAULT_AI, type AISettings, type AIProvider } from '@/types'
import { PROVIDER_BASE_URLS, PROVIDER_DEFAULT_MODELS, testAIConnection } from '@/lib/ai'
import { checkSlmSupport, isSlmLoaded, loadSlm, unloadSlm, type SlmSupport } from '@/lib/slm'
import { cn } from '@/lib/format'
import { useApp } from '@/state/AppContext'
import { Button, Card, Field, inputCls, OverlayScreen, ProgressBar, SubHeader } from '@/components/ui'

const PROVIDERS: Array<{ value: AIProvider; label: string }> = [
  { value: 'gemini', label: 'Google Gemini' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'custom', label: 'Custom OpenAI-compatible' },
]

export function AIEngine({ onClose }: { onClose: () => void }) {
  const { t, data, saveAISettings, toast } = useApp()
  const [support, setSupport] = useState<SlmSupport | null>(null)
  const [checking, setChecking] = useState(false)
  const [slmLoaded, setSlmLoaded] = useState(isSlmLoaded())
  const [slmBusy, setSlmBusy] = useState(false)
  const [slmProgress, setSlmProgress] = useState(0)
  const [slmError, setSlmError] = useState('')

  const [ai, setAi] = useState<AISettings>({ ...DEFAULT_AI, ...data.ai })
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; error?: string } | null>(null)
  const [savingKey, setSavingKey] = useState(false)
  const [showKey, setShowKey] = useState(false)

  const checkDevice = async () => {
    setChecking(true)
    try {
      const result = await checkSlmSupport()
      setSupport(result)
    } catch (err) {
      console.warn('[v0] SLM capability check failed', err)
      setSupport({ supported: false, reason: 'no_webgpu' })
    } finally {
      setChecking(false)
    }
  }

  const downloadModel = async () => {
    setSlmBusy(true)
    setSlmError('')
    setSlmProgress(0)
    try {
      await loadSlm((p) => setSlmProgress(p.progress))
      setSlmLoaded(true)
      setSlmProgress(1)
    } catch (err) {
      console.warn('[v0] Tier 2 model load failed', err)
      setSlmError(t('tier2_failed'))
    } finally {
      setSlmBusy(false)
    }
  }

  const removeModel = async () => {
    await unloadSlm()
    setSlmLoaded(false)
    setSlmProgress(0)
    setSlmError('')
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
    await saveAISettings(cleared)
    toast(t('done'))
  }

  return (
    <OverlayScreen>
      <SubHeader title={t('ai_title')} onBack={onClose} />
      <div className="screen-scroll px-5 pb-10">
        <p className="text-pretty text-[0.8125rem] leading-relaxed text-muted">{t('ai_intro')}</p>

        <Card className="mt-4 p-4">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-success-soft text-success">
              <Cpu className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[0.9375rem] font-bold leading-snug text-fg">{t('tier1_title')}</h2>
                <span className="inline-flex shrink-0 rounded-full bg-success-soft px-2.5 py-1 text-[0.6875rem] font-bold text-success">{t('tier1_badge')}</span>
              </div>
              <p className="mt-2 text-pretty text-[0.8125rem] leading-relaxed text-fg-soft">{t('tier1_body')}</p>
            </div>
          </div>
        </Card>

        <Card className="mt-3 p-4">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent-text">
              <Cpu className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[0.9375rem] font-bold leading-snug text-fg">{t('tier2_title')}</h2>
                <span className="inline-flex shrink-0 rounded-full border border-border bg-bg px-2.5 py-1 text-[0.6875rem] font-bold text-muted">{t('tier2_badge')}</span>
                {slmLoaded ? (
                  <span className="inline-flex shrink-0 rounded-full bg-success-soft px-2.5 py-1 text-[0.6875rem] font-bold text-success">{t('tier2_active')}</span>
                ) : null}
              </div>
              <p className="mt-2 text-pretty text-[0.8125rem] leading-relaxed text-fg-soft">{t('tier2_body')}</p>

              <div className="mt-3 space-y-2.5">
                {support === null ? (
                  <Button size="sm" variant="soft" onClick={() => void checkDevice()} disabled={checking}>
                    {checking ? <RefreshCw className="h-4 w-4 animate-cw-spin" /> : <Cpu className="h-4 w-4" />}
                    {checking ? t('tier2_checking') : t('tier2_check')}
                  </Button>
                ) : null}

                {support ? (
                  <div className="space-y-1.5 text-[0.78125rem] leading-relaxed">
                    <p className={support.supported ? 'font-semibold text-fg' : 'text-muted'}>
                      {support.supported ? t('tier2_ready', { gpu: support.gpu ?? 'WebGPU' }) : t('tier2_unsupported')}
                    </p>
                    {typeof support.ramGb === 'number' ? <p className="text-muted">{t('tier2_ram', { n: support.ramGb })}</p> : null}
                  </div>
                ) : null}

                {support?.supported && !slmLoaded ? (
                  <>
                    {slmBusy ? (
                      <div>
                        <p className="mb-1.5 flex items-center gap-1.5 text-[0.78125rem] font-semibold text-accent-text">
                          <RefreshCw className="h-3.5 w-3.5 animate-cw-spin" />
                          {slmProgress > 0.98 ? t('tier2_loading') : t('tier2_downloading')}
                        </p>
                        <ProgressBar value={slmProgress} />
                        <p className="tabular mt-1 text-right text-[0.75rem] text-muted">{Math.round(slmProgress * 100)}%</p>
                      </div>
                    ) : (
                      <Button size="sm" onClick={() => void downloadModel()}>
                        <Download className="h-4 w-4" />
                        {slmError ? t('try_again') : t('tier2_download')}
                      </Button>
                    )}
                    {slmError ? (
                      <p className="text-[0.78125rem] leading-relaxed text-danger" role="alert">
                        {slmError}
                      </p>
                    ) : null}
                  </>
                ) : null}

                {slmLoaded ? (
                  <Button size="sm" variant="outline" onClick={() => void removeModel()}>
                    <Trash2 className="h-4 w-4" />
                    {t('tier2_remove')}
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        </Card>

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
                <span className="text-[0.9375rem] font-bold leading-snug text-fg">{t('tier3_title')}</span>
                <span className="inline-flex shrink-0 rounded-full border border-border bg-bg px-2.5 py-1 text-[0.6875rem] font-bold text-muted">{t('tier3_badge')}</span>
              </span>
              <span className="mt-1 block text-[0.78125rem] leading-snug text-muted">{t('tier3_body')}</span>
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
                {data.ai.apiKey ? (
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
