import { AnimatePresence, motion, type Transition } from 'framer-motion'
import { ChevronLeft, X } from 'lucide-react'
import { useId, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from 'react'
import { cn } from '@/lib/format'
import { useApp } from '@/state/AppContext'

export function useMotionPreset() {
  const { appearance } = useApp()
  const mode = appearance.motion
  const reduced = mode === 'reduced'
  const sheet: Transition = reduced
    ? { duration: 0 }
    : mode === 'subtle'
      ? { duration: 0.18, ease: 'easeOut' }
      : { type: 'spring', stiffness: 420, damping: 36 }
  const screen: Transition = reduced
    ? { duration: 0 }
    : mode === 'subtle'
      ? { duration: 0.16, ease: 'easeOut' }
      : { type: 'spring', stiffness: 380, damping: 34 }
  const pop: Transition = reduced
    ? { duration: 0 }
    : mode === 'subtle'
      ? { duration: 0.15, ease: 'easeOut' }
      : { type: 'spring', stiffness: 520, damping: 22 }
  return { mode, reduced, sheet, screen, pop }
}

export function Wordmark({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
  <span
    role="img"
    aria-label="CashWarden"
    dir="ltr"
    className={cn('inline-flex select-none items-baseline whitespace-nowrap font-extrabold leading-none tracking-[-0.035em] text-fg', className)}
    style={style}
  >
      <span aria-hidden="true">CashWa</span>
      <span
        aria-hidden="true"
        style={{ color: '#169852', fontSize: '0.8em', lineHeight: 1, display: 'inline-block', marginInline: '0.015em', transform: 'translateY(0.015em)' }}
      >
        ₹
      </span>
      <span aria-hidden="true">den</span>
    </span>
  )
}

export function LogoBadge({ size = 88, className }: { size?: number; className?: string }) {
  return (
    <span
      className={cn('inline-flex shrink-0 items-center justify-center', className)}
      style={{ width: size, height: size }}
    >
      <img
        src="/cashwarden-logo.png"
        alt="CashWarden safe icon"
        width={size}
        height={size}
        className="h-full w-full object-contain"
        style={{ filter: 'drop-shadow(0 12px 16px rgba(20,69,47,0.32))' }}
        draggable={false}
      />
    </span>
  )
}

type ButtonVariant = 'primary' | 'soft' | 'outline' | 'ghost' | 'danger'
type ButtonSize = 'sm' | 'md' | 'lg'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
}

export function Button({ variant = 'primary', size = 'md', className, children, type = 'button', ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex min-w-0 select-none items-center justify-center gap-2 rounded-full text-center font-semibold leading-snug transition-[transform,background-color,color,border-color,opacity] duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:pointer-events-none disabled:opacity-45',
        size === 'sm' && 'min-h-9 px-3.5 text-[0.8125rem]',
        size === 'md' && 'min-h-11 px-5 text-sm',
        size === 'lg' && 'min-h-12 px-6 text-[0.9375rem]',
        variant === 'primary' && 'bg-accent text-accent-ink shadow-sm',
        variant === 'soft' && 'bg-accent-soft text-accent-text',
        variant === 'outline' && 'border border-border bg-card text-fg',
        variant === 'ghost' && 'text-fg-soft',
        variant === 'danger' && 'bg-danger text-plate',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  )
}

export function IconButton({
  label,
  children,
  className,
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full text-fg-soft transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:opacity-40',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  )
}

export function Card({ className, children, ...rest }: { className?: string; children: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('rounded-[22px] border border-border bg-card', className)} style={{ boxShadow: 'var(--shadow-card)' }} {...rest}>
      {children}
    </div>
  )
}

export const inputCls =
  'w-full rounded-2xl border border-border bg-bg px-4 py-3 text-[0.9375rem] leading-snug text-fg placeholder:text-muted/70 outline-none transition focus:border-accent focus:ring-2 focus:ring-accent-soft disabled:opacity-60'

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[0.8125rem] font-semibold text-fg-soft">{label}</span>
      {children}
      {hint ? <span className="mt-1.5 block text-[0.78125rem] leading-snug text-muted">{hint}</span> : null}
    </label>
  )
}

export function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean
  onChange: (value: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:opacity-40',
        checked ? 'bg-accent' : 'bg-border',
      )}
    >
      <span
        className={cn(
          'absolute top-0.5 h-6 w-6 rounded-full bg-plate shadow-sm transition-[left] duration-200',
          checked ? 'left-[22px]' : 'left-0.5',
        )}
      />
    </button>
  )
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
  ariaLabel,
}: {
  value: T
  onChange: (value: T) => void
  options: Array<{ value: T; label: string }>
  className?: string
  ariaLabel?: string
}) {
  const id = useId()
  const { sheet } = useMotionPreset()
  return (
    <div role="tablist" aria-label={ariaLabel} className={cn('flex w-full items-stretch gap-1 rounded-[26px] border border-border bg-card p-1', className)}>
      {options.map((option) => {
        const active = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(option.value)}
            className={cn(
              'relative min-h-9 min-w-0 flex-1 basis-0 rounded-full px-1 py-1.5 font-semibold leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
              active ? 'text-accent-ink' : 'text-muted',
            )}
          >
            {active ? <motion.span layoutId={`seg-${id}`} transition={sheet} className="absolute inset-0 rounded-full bg-accent" /> : null}
            <span className="relative z-10 block break-words text-balance" style={{ fontSize: 'clamp(11.5px, 0.75rem, 13.5px)' }}>
              {option.label}
            </span>
          </button>
        )
      })}
    </div>
  )
}

export function Chip({
  active,
  onClick,
  children,
  count,
}: {
  active?: boolean
  onClick?: () => void
  children: ReactNode
  count?: number
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[0.8125rem] font-semibold leading-tight transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
        active ? 'border-transparent bg-accent text-accent-ink' : 'border-border bg-card text-fg-soft',
      )}
    >
      <span>{children}</span>
      {typeof count === 'number' ? (
        <span className={cn('tabular rounded-full px-1.5 py-0.5 text-[0.6875rem]', active ? 'bg-accent-ink/15 text-accent-ink' : 'bg-accent-soft text-accent-text')}>
          {count}
        </span>
      ) : null}
    </button>
  )
}

export function EmptyState({ icon, title, body, action }: { icon: ReactNode; title: string; body: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-2 py-8 text-center">
      <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-[22px] bg-accent-soft text-accent-text">{icon}</div>
      <h3 className="text-balance text-[1.0625rem] font-bold leading-snug tracking-tight text-fg">{title}</h3>
      <p className="mt-2 max-w-[300px] text-pretty text-sm leading-relaxed text-muted">{body}</p>
      {action ? <div className="mt-5 w-full max-w-[280px]">{action}</div> : null}
    </div>
  )
}

export function SubHeader({ title, onBack, action }: { title: ReactNode; onBack: () => void; action?: ReactNode }) {
  const { t } = useApp()
  return (
    <header className="flex items-center gap-1 px-3 pb-2" style={{ paddingTop: 'max(10px, env(safe-area-inset-top))' }}>
      <IconButton label={t('back')} onClick={onBack}>
        <ChevronLeft className="h-5 w-5" />
      </IconButton>
      <h1 className="line-clamp-2 min-w-0 flex-1 px-1 text-[1.0625rem] font-bold leading-snug tracking-tight text-fg">{title}</h1>
      {action}
    </header>
  )
}

export function OverlayScreen({ children, className, ...rest }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('absolute inset-0 z-40 flex flex-col overflow-hidden bg-bg text-fg', className)} {...rest}>
      {children}
    </div>
  )
}

export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
}: {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  footer?: ReactNode
}) {
  const { sheet } = useMotionPreset()
  const { t } = useApp()
  return (
    <AnimatePresence>
      {open ? (
        <div className="absolute inset-0 z-[60] flex items-end justify-center" role="dialog" aria-modal="true" aria-label={title}>
          <motion.button
            type="button"
            aria-label={t('close')}
            onClick={onClose}
            className="absolute inset-0 bg-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={sheet}
          />
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={sheet}
            className="relative z-10 flex max-h-[90%] w-full flex-col rounded-t-[28px] border-t border-border bg-sheet"
            style={{ boxShadow: 'var(--shadow-sheet)', paddingBottom: 'env(safe-area-inset-bottom)' }}
          >
            <div className="relative flex items-center justify-between gap-2 px-5 pb-1 pt-5">
              <span aria-hidden="true" className="absolute left-1/2 top-2 h-1.5 w-10 -translate-x-1/2 rounded-full bg-border" />
              <h2 className="min-w-0 flex-1 pt-1 text-[1.125rem] font-bold leading-tight tracking-tight text-fg">{title}</h2>
              <IconButton label={t('close')} onClick={onClose} className="-mr-2">
                <X className="h-5 w-5" />
              </IconButton>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5 pt-2">{children}</div>
            {footer ? <div className="border-t border-border px-5 py-3.5">{footer}</div> : null}
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  )
}

export function ToastStack() {
  const { toasts } = useApp()
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-28 z-[90] flex flex-col items-center gap-2 px-6" aria-live="polite">
      <AnimatePresence>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.18 }}
            className={cn(
              'max-w-full rounded-full px-4 py-2.5 text-center text-[0.8125rem] font-semibold leading-snug',
              toast.tone === 'error' ? 'bg-danger text-plate' : 'bg-fg text-bg',
            )}
            style={{ boxShadow: 'var(--shadow-pill)' }}
          >
            {toast.message}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}

export function ProgressBar({ value, className }: { value: number; className?: string }) {
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-border', className)} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}>
      <div className="h-full rounded-full bg-accent transition-[width] duration-200" style={{ width: `${Math.max(4, Math.min(100, value * 100))}%` }} />
    </div>
  )
}

export function RowDivider() {
  return <div className="mx-5 h-px bg-border" aria-hidden="true" />
}

export function SettingsRow({
  icon,
  title,
  subtitle,
  onClick,
  right,
}: {
  icon: ReactNode
  title: string
  subtitle?: string
  onClick?: () => void
  right?: ReactNode
}) {
  const content = (
    <>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent-text">{icon}</span>
      <span className="min-w-0 flex-1 text-left">
        <span className="block break-words text-[0.9375rem] font-semibold leading-snug text-fg">{title}</span>
        {subtitle ? <span className="mt-0.5 block break-words text-[0.78125rem] leading-snug text-muted">{subtitle}</span> : null}
      </span>
      {right}
    </>
  )
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className="flex w-full min-h-[64px] items-center gap-3 px-5 py-3 text-left transition active:bg-accent-soft/60 focus-visible:outline-none focus-visible:bg-accent-soft">
        {content}
      </button>
    )
  }
  return <div className="flex w-full min-h-[64px] items-center gap-3 px-5 py-3">{content}</div>
}
