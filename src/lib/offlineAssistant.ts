import type { GuardAlert, Item, LanguageCode, RedFlag } from '@/types'
import { ruleById } from './redFlags'

export interface ClaimDraftParams {
  item: Item
  issueDescription: string
  userName: string
  purchaseDateFormatted: string
  expiryDateFormatted: string
  amountFormatted: string
}

/**
 * Generates a tailored, polite-and-firm warranty claim message 100% offline in <1 ms.
 */
export function draftTailoredClaim(params: ClaimDraftParams): string {
  const { item, issueDescription, userName, purchaseDateFormatted, expiryDateFormatted, amountFormatted } = params
  const recipient = item.brand || item.store || 'Customer Support Team'
  const issue = issueDescription.trim()

  const detailLines = [
    `• Product: ${item.title}`,
    item.brand ? `• Brand: ${item.brand}` : '',
    item.store ? `• Purchased from: ${item.store}` : '',
    item.serial ? `• Serial / Chassis / IMEI: ${item.serial}` : '',
    purchaseDateFormatted && purchaseDateFormatted !== '-' ? `• Purchase date: ${purchaseDateFormatted}` : '',
    amountFormatted && amountFormatted !== '-' ? `• Invoice amount: ${amountFormatted}` : '',
    expiryDateFormatted ? `• Warranty valid until: ${expiryDateFormatted}` : '',
  ].filter(Boolean)

  const problemSentence = issue
    ? `I am writing to request a warranty claim because the product has developed the following issue during normal use: ${issue.replace(/[.]+$/, '')}.`
    : 'I am writing to request a warranty service claim because the product has developed a defect during normal use.'

  const sender = userName.trim() || 'Customer'

  return [
    `Dear ${recipient} Support,`,
    '',
    problemSentence,
    '',
    ...detailLines,
    '',
    'A copy of the purchase invoice is attached for verification. Please arrange a free repair or replacement under warranty and share the service request number and timeline within 48 hours.',
    '',
    'If this issue remains unresolved, I will have to escalate the matter to the National Consumer Helpline (1915 / consumerhelpline.gov.in).',
    '',
    'Thank you,',
    sender,
  ].join('\n')
}

export interface DisputeDraftParams {
  alert: GuardAlert
  userName: string
  amountFormatted: string
  avgFormatted: string
  datesFormatted: string
}

/**
 * Generates a crisp billing dispute / refund request message 100% offline in <1 ms.
 */
export function draftBillingDispute(params: DisputeDraftParams): string {
  const { alert, userName, amountFormatted, avgFormatted, datesFormatted } = params
  const sender = userName.trim() || 'Customer'

  let opening = ''
  let ask = ''

  if (alert.kind === 'duplicate') {
    opening = `I noticed a possible duplicate charge of ${amountFormatted} from ${alert.merchant} on ${datesFormatted}.`
    ask = `Please verify these transactions and initiate a full refund/reversal of the duplicate ${amountFormatted} charge within 48 hours.`
  } else if (alert.kind === 'repeat') {
    const count = alert.count ?? alert.dates.length
    opening = `My statement shows ${count} repeated charges of ${amountFormatted} from ${alert.merchant} (${datesFormatted}).`
    ask = 'Please confirm why these multiple charges occurred, cancel any unintended recurring mandate, and refund any unauthorized debit within 48 hours.'
  } else {
    const pct = alert.percent ?? 0
    opening = `My latest bill from ${alert.merchant} was ${amountFormatted}, which is ${pct}% higher than my usual average of ${avgFormatted} (${datesFormatted}).`
    ask = 'Please share an itemized breakdown of the extra charges and adjust or refund any billing error within 48 hours.'
  }

  return [
    `Dear ${alert.merchant} Support,`,
    '',
    opening,
    '',
    ask,
    '',
    'Please reply with a ticket or reference number for my records.',
    '',
    'Thank you,',
    sender,
  ].join('\n')
}

/**
 * Builds a prioritized, localized offline action checklist from detected fine-print red flags.
 */
export function buildRedFlagActionPlan(
  entries: Array<{ flag: RedFlag; source: string }>,
  language: LanguageCode,
): string {
  if (!entries.length) return ''

  const seen = new Set<string>()
  const unique: Array<{ flag: RedFlag; source: string }> = []
  for (const entry of entries) {
    const key = `${entry.flag.ruleId}::${entry.source}`
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(entry)
  }

  unique.sort((a, b) => (a.flag.severity === b.flag.severity ? 0 : a.flag.severity === 'high' ? -1 : 1))
  const top = unique.slice(0, 5)

  return top
    .map((entry, idx) => {
      const rule = ruleById(entry.flag.ruleId)
      const title = rule ? (rule.titles[language] || rule.titles.en) : entry.flag.ruleId
      const explanation = rule ? (rule.explanations[language] || rule.explanations.en) : entry.flag.excerpt
      const tag = entry.flag.severity === 'high' ? '[High priority]' : '[Watch]'
      return `${idx + 1}. ${tag} ${title} (${entry.source})\n${explanation}`
    })
    .join('\n\n')
}
