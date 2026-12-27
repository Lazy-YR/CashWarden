import { Delete, Fingerprint } from 'lucide-react'
import { useEffect } from 'react'
import { cn } from '@/lib/format'

function haptic(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(8)
  } catch {
    // ignore
  }
}

export function PinDots({
  length,
  filled,
  errorKey,
  label,
}: {
  length: number
  filled: number
  errorKey?: number
  label?: string
}) {
  return (
    <div
      key={errorKey && errorKey > 0 ? `err-${errorKey}` : 'ok'}
      role="status"
      aria-label={label}
      className={cn('flex min-h-10 items-center justify-center gap-3', errorKey && errorKey > 0 ? 'animate-shake' : '')}
    >
      {Array.from({ length }).map((_, index) => (
        <span
          key={index}
          className={cn(
            'h-3.5 w-3.5 rounded-full transition-all duration-150',
            index < filled ? 'scale-110 bg-accent' : 'border-2 border-border bg-transparent',
          )}
        />
      ))}
    </div>
  )
}

export function PinPad({
  onDigit,
  onBackspace,
  onBiometric,
  showBiometric,
  disabled,
}: {
  onDigit: (digit: string) => void
  onBackspace: () => void
  onBiometric?: () => void
  showBiometric?: boolean
  disabled?: boolean
}) {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (disabled) return
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return
      if (/^[0-9]$/.test(event.key)) {
        event.preventDefault()
        onDigit(event.key)
      } else if (event.key === 'Backspace') {
        event.preventDefault()
        onBackspace()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onDigit, onBackspace, disabled])

  const press = (digit: string) => {
    if (disabled) return
    haptic()
    onDigit(digit)
  }

  const keyCls =
    'flex h-[58px] select-none items-center justify-center rounded-2xl border border-border bg-card text-[1.5rem] font-semibold leading-none text-fg transition active:scale-[0.96] active:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40'

  return (
    <div className="mx-auto grid w-full max-w-[300px] grid-cols-3 gap-2.5" aria-label="PIN keypad">
      {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
        <button key={digit} type="button" className={keyCls} onClick={() => press(digit)} disabled={disabled} aria-label={digit}>
          {digit}
        </button>
      ))}
      {showBiometric && onBiometric ? (
        <button
          type="button"
          onClick={() => {
            if (!disabled) {
              haptic()
              onBiometric()
            }
          }}
          disabled={disabled}
          aria-label="Biometric unlock"
          className="flex h-[58px] items-center justify-center rounded-2xl text-accent-text transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40"
        >
          <Fingerprint className="h-7 w-7" />
        </button>
      ) : (
        <span aria-hidden="true" />
      )}
      <button type="button" className={keyCls} onClick={() => press('0')} disabled={disabled} aria-label="0">
        0
      </button>
      <button
        type="button"
        onClick={() => {
          if (disabled) return
          haptic()
          onBackspace()
        }}
        disabled={disabled}
        aria-label="Backspace"
        className="flex h-[58px] items-center justify-center rounded-2xl text-muted transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40"
      >
        <Delete className="h-6 w-6" />
      </button>
    </div>
  )
}
