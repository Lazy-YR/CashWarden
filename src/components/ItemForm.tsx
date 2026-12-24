import { useState } from 'react'
import { CATEGORY_META, type Category, type Item, type RedFlag } from '@/types'
import { parseAmountInput } from '@/lib/format'
import { useApp } from '@/state/AppContext'
import { Button, Field, inputCls } from '@/components/ui'

export interface ItemFormValue {
  id?: string
  category: Category
  title: string
  brand?: string
  store?: string
  amount?: number
  serial?: string
  model?: string
  purchaseDate?: string
  expiryDate?: string
  cycle?: Item['cycle']
  balance?: number
  code?: string
  supportPhone?: string
  supportEmail?: string
  notes?: string
  reminderLeadDays?: number
  redFlags?: RedFlag[]
  ocrText?: string
  documentIds?: string[]
  status?: Item['status']
  statusAt?: string
  createdAt?: string
  reminderFiredFor?: string
}

const ALL_CATEGORIES: Category[] = ['warranty', 'subscription', 'return', 'giftcard', 'insurance', 'amc', 'medicine', 'renewal']

function clean(value: string): string | undefined {
  const trimmed = value.trim()
  return trimmed ? trimmed : undefined
}

export function ItemForm({
  initial,
  onSubmit,
  submitLabel,
  submitting,
  onCancel,
}: {
  initial: ItemFormValue
  onSubmit: (value: ItemFormValue) => void | Promise<void>
  submitLabel: string
  submitting?: boolean
  onCancel?: () => void
}) {
  const { t } = useApp()
  const [title, setTitle] = useState(initial.title ?? '')
  const [category, setCategory] = useState<Category>(initial.category ?? 'warranty')
  const [brand, setBrand] = useState(initial.brand ?? '')
  const [store, setStore] = useState(initial.store ?? '')
  const [amount, setAmount] = useState(typeof initial.amount === 'number' ? String(initial.amount) : '')
  const [purchaseDate, setPurchaseDate] = useState(initial.purchaseDate ?? '')
  const [expiryDate, setExpiryDate] = useState(initial.expiryDate ?? '')
  const [leadDays, setLeadDays] = useState(String(initial.reminderLeadDays ?? CATEGORY_META[initial.category ?? 'warranty'].defaultLead))
  const [leadTouched, setLeadTouched] = useState(typeof initial.reminderLeadDays === 'number')
  const [serial, setSerial] = useState(initial.serial ?? '')
  const [model, setModel] = useState(initial.model ?? '')
  const [cycle, setCycle] = useState<NonNullable<Item['cycle']>>(initial.cycle ?? 'monthly')
  const [balance, setBalance] = useState(typeof initial.balance === 'number' ? String(initial.balance) : '')
  const [code, setCode] = useState(initial.code ?? '')
  const [supportPhone, setSupportPhone] = useState(initial.supportPhone ?? '')
  const [supportEmail, setSupportEmail] = useState(initial.supportEmail ?? '')
  const [notes, setNotes] = useState(initial.notes ?? '')
  const [error, setError] = useState('')

  const isGift = category === 'giftcard'
  const isSub = category === 'subscription'
  const showsSerial = category === 'warranty' || category === 'insurance' || category === 'amc' || category === 'return'
  const showsSupport = category === 'warranty' || category === 'insurance' || category === 'amc'

  const handleCategory = (next: Category) => {
    setCategory(next)
    if (!leadTouched) setLeadDays(String(CATEGORY_META[next].defaultLead))
  }

  const submit = () => {
    if (!title.trim()) {
      setError(t('title_required'))
      return
    }
    setError('')
    const leadNum = Number(leadDays)
    const value: ItemFormValue = {
      id: initial.id,
      status: initial.status,
      statusAt: initial.statusAt,
      createdAt: initial.createdAt,
      reminderFiredFor: initial.reminderFiredFor,
      redFlags: initial.redFlags,
      ocrText: initial.ocrText,
      documentIds: initial.documentIds ?? [],
      category,
      title: title.trim(),
      brand: clean(brand),
      store: clean(store),
      amount: parseAmountInput(amount),
      purchaseDate: purchaseDate || undefined,
      expiryDate: expiryDate || undefined,
      reminderLeadDays: Number.isFinite(leadNum) && leadNum >= 0 ? Math.round(leadNum) : CATEGORY_META[category].defaultLead,
      serial: clean(serial),
      model: clean(model),
      cycle: isSub ? cycle : undefined,
      balance: isGift ? parseAmountInput(balance) : undefined,
      code: isGift ? clean(code)?.toUpperCase() : undefined,
      supportPhone: clean(supportPhone),
      supportEmail: clean(supportEmail),
      notes: clean(notes),
    }
    void onSubmit(value)
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <Field label={t('f_title')}>
        <input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder={t('f_title')} />
      </Field>

      <Field label={t('f_category')}>
        <select className={inputCls} value={category} onChange={(e) => handleCategory(e.target.value as Category)}>
          {ALL_CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {t(`cat_${cat}`)}
            </option>
          ))}
        </select>
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label={t('f_amount')}>
          <input className={inputCls} value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="0" />
        </Field>
        <Field label={t('f_lead')}>
          <input
            className={inputCls}
            value={leadDays}
            onChange={(e) => {
              setLeadDays(e.target.value.replace(/[^\d]/g, ''))
              setLeadTouched(true)
            }}
            inputMode="numeric"
            placeholder="7"
          />
        </Field>
      </div>

      <div className="grid grid-cols-1 gap-3 min-[390px]:grid-cols-2">
        <Field label={t('f_purchase')}>
          <input className={inputCls} type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} />
        </Field>
        <Field label={t('f_expiry')}>
          <input className={inputCls} type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} />
        </Field>
      </div>

      {isSub ? (
        <Field label={t('f_cycle')}>
          <select className={inputCls} value={cycle} onChange={(e) => setCycle(e.target.value as NonNullable<Item['cycle']>)}>
            <option value="weekly">{t('cycle_weekly')}</option>
            <option value="monthly">{t('cycle_monthly')}</option>
            <option value="quarterly">{t('cycle_quarterly')}</option>
            <option value="yearly">{t('cycle_yearly')}</option>
          </select>
        </Field>
      ) : null}

      {isGift ? (
        <div className="grid grid-cols-1 gap-3 min-[390px]:grid-cols-2">
          <Field label={t('f_balance')}>
            <input className={inputCls} value={balance} onChange={(e) => setBalance(e.target.value)} inputMode="decimal" placeholder="0" />
          </Field>
          <Field label={t('f_code')}>
            <input className={inputCls} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} autoCapitalize="characters" autoComplete="off" placeholder="XXXX-XXXX" />
          </Field>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 min-[390px]:grid-cols-2">
        <Field label={t('f_brand')}>
          <input className={inputCls} value={brand} onChange={(e) => setBrand(e.target.value)} autoComplete="off" />
        </Field>
        <Field label={t('f_store')}>
          <input className={inputCls} value={store} onChange={(e) => setStore(e.target.value)} autoComplete="off" />
        </Field>
      </div>

      {showsSerial ? (
        <div className="grid grid-cols-1 gap-3 min-[390px]:grid-cols-2">
          <Field label={t('f_serial')}>
            <input className={inputCls} value={serial} onChange={(e) => setSerial(e.target.value)} autoComplete="off" autoCapitalize="characters" />
          </Field>
          <Field label={t('f_model')}>
            <input className={inputCls} value={model} onChange={(e) => setModel(e.target.value)} autoComplete="off" />
          </Field>
        </div>
      ) : null}

      {showsSupport ? (
        <div className="grid grid-cols-1 gap-3 min-[390px]:grid-cols-2">
          <Field label={t('f_phone')}>
            <input className={inputCls} value={supportPhone} onChange={(e) => setSupportPhone(e.target.value)} inputMode="tel" autoComplete="off" />
          </Field>
          <Field label={t('f_email')}>
            <input className={inputCls} value={supportEmail} onChange={(e) => setSupportEmail(e.target.value)} inputMode="email" autoComplete="off" />
          </Field>
        </div>
      ) : null}

      <Field label={t('f_notes')}>
        <textarea className={`${inputCls} min-h-[88px] resize-none`} value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />
      </Field>

      {error ? (
        <p className="text-[0.8125rem] font-medium text-danger" role="alert">
          {error}
        </p>
      ) : null}

      <div className="flex flex-col gap-2 pt-1">
        <Button type="submit" size="lg" className="w-full" disabled={submitting}>
          {submitLabel}
        </Button>
        {onCancel ? (
          <Button type="button" variant="ghost" size="md" className="w-full" onClick={onCancel} disabled={submitting}>
            {t('cancel')}
          </Button>
        ) : null}
      </div>
    </form>
  )
}
