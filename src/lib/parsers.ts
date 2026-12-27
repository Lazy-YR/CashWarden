import type { Category, RedFlag, Transaction } from '@/types'
import { addDays, addMonths, addYears, toISODate, todayISO } from './format'
import { detectRedFlags } from './redFlags'

export interface ParsedItemDraft {
  title: string
  category: Category
  brand?: string
  store?: string
  amount?: number
  purchaseDate?: string
  expiryDate?: string
  cycle?: 'weekly' | 'monthly' | 'quarterly' | 'yearly'
  balance?: number
  code?: string
  serial?: string
  supportPhone?: string
  supportEmail?: string
  notes?: string
  redFlags: RedFlag[]
  ocrText: string
}

const MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
}

const DATE_REGEX_SOURCE =
  '(?:\\d{4}-\\d{1,2}-\\d{1,2}|\\d{1,2}[\\/\\-\\.]\\d{1,2}[\\/\\-\\.](?:\\d{4}|\\d{2})|\\d{1,2}[\\s\\-](?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[\\s\\-]\\d{2,4}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\s+\\d{1,2},?\\s+\\d{4})'

/** General numeric normalization for OCR output (stray spaces/missing separators in dates and decimals). */
function normalizeOcrForParsing(raw: string): string {
  let s = (raw || '').replace(/\r/g, '\n')
  // Repair spaces around numeric date separators or split 4-digit years
  s = s.replace(
    /\b(\d{1,2})\s*([\/\-\.])\s*(\d{1,2})\s*([\/\-\.])\s*((?:19|20)\d{1,2})\s+(\d{1,2})\b/g,
    (full, d, sep1, m, sep2, y1, y2) => {
      const year = `${y1}${y2}`
      return year.length === 4 ? `${d}${sep1}${m}${sep2}${year}` : full
    },
  )
  s = s.replace(/\b(\d{1,2})\s*([\/\-\.])\s*(\d{1,2})\s*([\/\-\.])\s*(\d{2,4})\b/g, '$1$2$3$4$5')
  // Repair a single dropped separator in 8-digit DD/MMYYYY or DDMM/YYYY dates
  s = s.replace(/\b(\d{1,2})([\/\-\.])(\d{2})((?:19|20)\d{2})\b/g, '$1$2$3$2$4')
  s = s.replace(/\b(\d{2})(\d{2})([\/\-\.])((?:19|20)\d{2})\b/g, '$1$3$2$3$4')
  // Repair letter O misread as zero in two-digit decimal tails
  s = s.replace(/(\d)\.([0-9Oo]{2})\b/g, (_, whole, dec) => `${whole}.${dec.replace(/[Oo]/g, '0')}`)
  // Repair comma misread as decimal dot when followed by exactly two digits
  s = s.replace(/(\d),(\d{2})(?![\d,])/g, '$1.$2')
  return s
}

function validISO(y: number, m: number, d: number): string | undefined {
  if (y < 1995 || y > 2060 || m < 1 || m > 12 || d < 1 || d > 31) return undefined
  const dt = new Date(y, m - 1, d)
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return undefined
  return toISODate(dt)
}

export function parseDateFlexible(raw: string): string | undefined {
  const s = normalizeOcrForParsing(raw).trim().toLowerCase().replace(/,/g, ' ')
  // ISO
  let m = /^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})$/.exec(s)
  if (m) return validISO(Number(m[1]), Number(m[2]), Number(m[3]))
  // DD/MM/YYYY or DD-MM-YY (Indian order)
  m = /^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})$/.exec(s)
  if (m) {
    let y = Number(m[3])
    if (y < 100) y += y > 70 ? 1900 : 2000
    let d = Number(m[1])
    let mo = Number(m[2])
    if (mo > 12 && d <= 12) {
      ;[d, mo] = [mo, d]
    }
    return validISO(y, mo, d)
  }
  // DD MMM YYYY or DD-MMM-YY
  m = /^(\d{1,2})[\s\-]([a-z]+)[\s\-](\d{2,4})$/.exec(s)
  if (m && MONTHS[m[2]]) {
    let y = Number(m[3])
    if (y < 100) y += y > 70 ? 1900 : 2000
    return validISO(y, MONTHS[m[2]], Number(m[1]))
  }
  // MMM DD YYYY
  m = /^([a-z]+)\s+(\d{1,2})\s+(\d{4})$/.exec(s)
  if (m && MONTHS[m[1]]) {
    return validISO(Number(m[3]), MONTHS[m[1]], Number(m[2]))
  }
  // 8-digit DDMMYYYY
  m = /^(\d{2})(\d{2})(20\d{2}|19\d{2})$/.exec(s)
  if (m) {
    return validISO(Number(m[3]), Number(m[2]), Number(m[1]))
  }
  return undefined
}

export function parseDateFromCell(value: unknown): string | undefined {
  if (value == null) return undefined
  if (value instanceof Date && !Number.isNaN(value.getTime())) return toISODate(value)
  if (typeof value === 'number' && value > 20000 && value < 60000) {
    const utc = Math.round((value - 25569) * 86400 * 1000)
    const d = new Date(utc)
    return toISODate(new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
  }
  const str = String(value).trim()
  if (!str) return undefined
  const direct = parseDateFlexible(str)
  if (direct) return direct
  const normalized = normalizeOcrForParsing(str)
  const m = new RegExp(DATE_REGEX_SOURCE, 'i').exec(normalized)
  if (m) return parseDateFlexible(m[0])
  return undefined
}

export function extractDates(text: string): Array<{ iso: string; index: number; raw: string }> {
  const normalized = normalizeOcrForParsing(text)
  const out: Array<{ iso: string; index: number; raw: string }> = []
  const re = new RegExp(DATE_REGEX_SOURCE, 'gi')
  let m: RegExpExecArray | null
  while ((m = re.exec(normalized)) !== null) {
    const iso = parseDateFlexible(m[0])
    if (iso) out.push({ iso, index: m.index, raw: m[0] })
  }
  return out
}

function parseMoneyToken(raw: string): number | undefined {
  const fixed = raw.trim().replace(/(\d),(\d{2})(?![\d,])$/, '$1.$2')
  const cleaned = fixed.replace(/[₹,\s]/g, '').replace(/rs\.?/i, '').replace(/inr/i, '')
  const n = Number(cleaned)
  if (!Number.isFinite(n) || n <= 0 || n > 50000000) return undefined
  return Math.round(n * 100) / 100
}

export function extractTotal(textRaw: string): number | undefined {
  const text = normalizeOcrForParsing(textRaw)

  // Priority 1: Explicit final total labels (checks same line and immediate next line for tabular layouts)
  const strongLabelRe =
    /\b(?:grand\s+total|net\s+payable|total\s+payable|amount\s+payable|amount\s+paid|invoice\s+total|invoice\s+value|total\s+invoice\s+value|net\s+amount|bill\s+amount|final\s+amount|total\s+amount)\b/gi
  let strongBest: number | undefined
  let sm: RegExpExecArray | null
  while ((sm = strongLabelRe.exec(text)) !== null) {
    const tail = text.slice(sm.index + sm[0].length, Math.min(text.length, sm.index + sm[0].length + 96))
    const tailLines = tail.split('\n').slice(0, 2)
    const candidateLines = [tailLines[0] ?? '']
    if (tailLines[1] && /^[\s|₹rs.,0-9\-]{1,28}$/i.test(tailLines[1].trim())) {
      candidateLines.push(tailLines[1])
    }
    const windowStr = candidateLines.join(' ')
    const numMatches = [...windowStr.matchAll(/(?:₹|rs\.?|inr)?\s*([\d][\d,]*(?:\.\d{1,2})?)/gi)]
    for (const nm of numMatches) {
      const rawNum = nm[1]
      if (!rawNum.includes('.') && !rawNum.includes(',') && rawNum.length >= 7) continue
      const val = parseMoneyToken(rawNum)
      if (val !== undefined && (strongBest === undefined || val > strongBest)) strongBest = val
    }
  }
  if (strongBest !== undefined) return strongBest

  // Priority 2: General price/cost/total labels (excluding sub-totals and tax/fee rows)
  const secondaryPatterns = [
    /\b(?:cost|price|mrp|total\s+cost|product\s+price|selling\s+price|total)\b[\s:|\-\[\],]{0,20}(?:₹|rs\.?|inr)?\s*([\d][\d,]*(?:\.\d{1,2})?)/gi,
    /(?:₹|rs\.?|inr)\s*([\d][\d,]*(?:\.\d{1,2})?)[^\n]{0,20}\b(?:paid|total|debited|transferred|sent|only)\b/gi,
  ]
  let best: number | undefined
  for (const re of secondaryPatterns) {
    let m: RegExpExecArray | null
    while ((m = re.exec(text)) !== null) {
      const before = text.slice(Math.max(0, m.index - 18), m.index).toLowerCase()
      const lineTail = text.slice(m.index, Math.min(text.length, m.index + 32)).toLowerCase()
      if (/sub\s*$/.test(before) || /sub-/.test(m[0].toLowerCase().slice(0, 4))) continue
      if (/\b(labour|labor|gst|cgst|sgst|igst|tax|discount|shipping)\b/.test(lineTail)) continue
      const value = parseMoneyToken(m[1])
      if (value !== undefined && (best === undefined || value > best)) best = value
    }
  }
  if (best !== undefined) return best

  // Priority 3: Largest explicit currency-prefixed amount
  const re = /(?:₹|rs\.?|inr)\s*([\d][\d,]*(?:\.\d{1,2})?)/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    const value = parseMoneyToken(m[1])
    if (value !== undefined && (best === undefined || value > best)) best = value
  }
  return best
}

const UNAMBIGUOUS_BRANDS = [
  'Samsung', 'LG', 'Sony', 'Whirlpool', 'Godrej', 'Havells', 'Philips', 'boAt', 'Realme', 'Redmi', 'Xiaomi',
  'OnePlus', 'iPhone', 'Vivo', 'Oppo', 'Motorola', 'Dell', 'HP', 'Lenovo', 'Asus', 'Acer', 'Canon', 'Epson',
  'Logitech', 'Zebronics', 'Portronics', 'Anker', 'JBL', 'Sennheiser', 'Bosch', 'IFB', 'Voltas', 'Blue Star',
  'Daikin', 'Haier', 'Hitachi', 'Panasonic', 'Crompton', 'Bajaj', 'Usha', 'Atomberg', 'Hawkins', 'Sujata',
  'Cello', 'Borosil', 'Aquaguard', 'Faber', 'Fastrack', 'Mahindra', 'Swaraj', 'Sonalika', 'John Deere', 'Tata',
  'Maruti', 'Honda', 'Hyundai', 'TVS', 'Royal Enfield', 'Ather', 'Ola', 'Netflix', 'Prime Video', 'Hotstar',
  'JioHotstar', 'Spotify', 'YouTube', 'Zee5', 'SonyLIV', 'Sun NXT', 'Aha', 'Google One', 'iCloud', 'Canva',
  'Zomato', 'Swiggy', 'Apollo', 'Himalaya', 'Dabur', 'Patanjali', 'Nivea', 'Loreal', 'Nike', 'Adidas', 'Puma',
  'Decathlon',
]

// Brands that are also common English words require matching product context
const CONTEXTUAL_BRANDS: Array<{ name: string; requireContext: RegExp; forbidNearby?: RegExp }> = [
  { name: 'Carrier', requireContext: /\b(ac|a\/c|air\s*conditioner|split|window|inverter|ton|cooling|hvac)\b/i, forbidNearby: /\b(axle|rear|bearing|wheel|bag|charge|charges|fee)\b/i },
  { name: 'Noise', requireContext: /\b(watch|smartwatch|earbuds|headphones|buds|colorfit|audio)\b/i },
  { name: 'Nothing', requireContext: /\b(phone|ear|buds|cmf|mobile|smartphone)\b/i },
  { name: 'Apple', requireContext: /\b(iphone|ipad|macbook|airpods|watch|imac|care|store|india\s+pvt)\b/i },
  { name: 'Hero', requireContext: /\b(bike|motorcycle|scooter|splendor|xpulse|cycle|bicycle|motocorp)\b/i },
  { name: 'Prestige', requireContext: /\b(cooker|stove|kettle|induction|mixer|chimney|kitchen|cookware|pan)\b/i },
  { name: 'Orient', requireContext: /\b(fan|cooler|geyser|heater|electric|led|bulb)\b/i },
  { name: 'Butterfly', requireContext: /\b(mixer|grinder|cooker|stove|kettle|flask|kitchen)\b/i },
  { name: 'Pigeon', requireContext: /\b(cooker|stove|kettle|induction|chopper|flask|kitchen)\b/i },
  { name: 'Milton', requireContext: /\b(bottle|flask|tiffin|thermosteel|casserole|lunch)\b/i },
  { name: 'Kent', requireContext: /\b(ro|water\s*purifier|purifier|filter|mineral|uv|uf)\b/i },
  { name: 'Titan', requireContext: /\b(watch|eyewear|eyeplus|smartwatch|chronograph|raga|edge)\b/i },
  { name: 'Lloyd', requireContext: /\b(ac|air\s*conditioner|tv|washing\s*machine|refrigerator|havells)\b/i },
]

const PRODUCT_KEYWORDS = [
  'headphones', 'earbuds', 'earphones', 'speaker', 'soundbar', 'laptop', 'macbook', 'desktop', 'monitor', 'tablet',
  'ipad', 'smartphone', 'mobile', 'phone', 'watch', 'smartwatch', 'television', 'smart tv', 'tv', 'refrigerator',
  'fridge', 'washing machine', 'air conditioner', 'inverter ac', 'split ac', 'microwave', 'oven', 'mixer', 'grinder',
  'water purifier', 'geyser', 'cooler', 'fan', 'iron', 'vacuum', 'camera', 'printer', 'router', 'keyboard', 'mouse',
  'power bank', 'charger', 'tractor', 'scooter', 'motorcycle', 'bike', 'car', 'battery', 'inverter', 'mattress',
  'bicycle', 'helmet', 'shoes',
]

const STORE_WORDS = [
  'amazon', 'flipkart', 'myntra', 'ajio', 'croma', 'reliance digital', 'vijay sales', 'tata cliq', 'meesho', 'nykaa',
  'dmart', 'big bazaar', 'more supermarket', 'reliance fresh', 'electronic', 'electronics', 'enterprises', 'traders',
  'agro', 'motors', 'automobiles', 'mart', 'bazaar', 'supermarket', 'hypermarket', 'retail', 'stores', 'store',
  'pharmacy', 'medical', 'chemist', 'cafe', 'restaurant', 'foods', 'hotel', 'bakers', 'bakery', 'mobile', 'mobiles',
  'world', 'digital', 'agency', 'services', 'solutions', 'stationery', 'book', 'books', 'fashion', 'lifestyle',
  'pvt. ltd', 'pvt ltd', 'private limited', 'limited',
]

function guessBrand(text: string): string | undefined {
  for (const brand of UNAMBIGUOUS_BRANDS) {
    const re = new RegExp(`\\b${brand.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i')
    if (re.test(text)) return brand
  }
  for (const entry of CONTEXTUAL_BRANDS) {
    const re = new RegExp(`\\b${entry.name.toLowerCase()}\\b`, 'i')
    const match = re.exec(text)
    if (!match) continue
    if (entry.forbidNearby) {
      const nearby = text.slice(Math.max(0, match.index - 24), Math.min(text.length, match.index + entry.name.length + 32))
      if (entry.forbidNearby.test(nearby)) continue
    }
    if (entry.requireContext.test(text)) return entry.name
  }
  return undefined
}

function cleanLine(line: string): string {
  return line.replace(/[\t]+/g, ' ').replace(/\s+/g, ' ').trim()
}

function cleanCellValue(raw: string): string {
  return raw
    .replace(/^[\s:|_\-\[\]]+/, '')
    .replace(/[\s:|_\-\[\]]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function guessStore(text: string, lines: string[]): string | undefined {
  const labeled =
    /\b(?:dealer\s+name|sold\s+by|seller\s+name|seller|store\s+name|merchant\s+name|vendor\s+name|billed\s+by|retailer|shop\s+name)\b[\s:|\-_]{1,10}([^\n]+)/i.exec(
      text,
    )
  if (labeled) {
    let val = labeled[1].split(/\s*\|\s*|\b(?:sale\s+date|date\s+of|invoice\s+no|dealer\s+code|gstin|phone|mobile|address)\b/i)[0]
    val = cleanCellValue(val)
    if (val.length >= 2 && !/^\d+$/.test(val)) return val.slice(0, 48)
  }

  for (const raw of lines) {
    const line = cleanLine(raw)
    if (!line || line.length > 75) continue
    const lower = line.toLowerCase()
    if (/^(to|from|tax\s+invoice|cash\s+memo|invoice|bill|receipt|warranty\s+claim|credit\s+card|debit\s+card|upi|gstin|thank\s+you)\b/.test(lower)) {
      continue
    }
    if (STORE_WORDS.some((w) => lower.includes(w))) {
      const cleaned = line
        .replace(/^(m\/s\.?\s+|messrs\.?\s+)/i, '')
        .replace(/[|*\[\]]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
      if (cleaned.length >= 3) return cleaned.slice(0, 48)
    }
  }
  return undefined
}

function stripDocumentLabels(s: string): string {
  return s
    .replace(/\b(?:tax\s+invoice|warranty\s+claim\s+invoice\s+format|warranty\s+invoice|invoice|receipt|cash\s+memo|bill|format|copy)\b/gi, '')
    .replace(/[|_\-\[\]:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function guessTitle(text: string, lines: string[], category: Category, store?: string, brand?: string): string {
  const labeledProduct = /\b(?:product\s+name|item\s+name|model\s+name|appliance|vehicle\s+name)\b[\s:|\-]{1,8}([^\n|]+)/i.exec(text)
  if (labeledProduct) {
    const val = cleanCellValue(labeledProduct[1])
    if (val.length >= 3 && val.length <= 50 && !/^(part\s+no|qty|amount|price|s\.?\s*no)/i.test(val)) {
      return brand && !val.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ${val}`.slice(0, 48) : val.slice(0, 48)
    }
  }

  if (brand) {
    const brandLine = lines.find((l) => l.toLowerCase().includes(brand.toLowerCase()) && l.length <= 64)
    if (brandLine) {
      const cleaned = stripDocumentLabels(brandLine)
      if (cleaned.length >= brand.length + 2 && cleaned.length <= 48) {
        return cleaned
      }
    }
  }

  const lower = text.toLowerCase()
  const matchedProduct = PRODUCT_KEYWORDS.find((kw) => new RegExp(`\\b${kw.replace(/\s+/g, '\\s+')}\\b`, 'i').test(lower))
  if (matchedProduct) {
    const titled = matchedProduct.replace(/\b\w/g, (c) => c.toUpperCase())
    if (brand && !titled.toLowerCase().includes(brand.toLowerCase())) return `${brand} ${titled}`.slice(0, 48)
    if (/warranty\s+claim/i.test(text)) return `${titled} Warranty Claim`.slice(0, 48)
    return titled
  }

  if (category === 'subscription' && brand) return `${brand} subscription`
  if (category === 'giftcard' && brand) return `${brand} gift card`
  if (brand) return brand
  if (store) return store

  const looksLikeAddress = (s: string) => /\d{4,}|road|street|nagar|colony|sector|district|pin\s*code|gstin|@|\bwww\.|https?:/i.test(s)
  const firstGoodLine = lines.find((l) => {
    const c = stripDocumentLabels(cleanLine(l))
    return (
      c.length >= 4 &&
      c.length <= 54 &&
      /[a-zA-Z\u0900-\u097F]{3,}/.test(c) &&
      !/^(to|from|bill\s+to|ship\s+to|customer|dealer|date|gstin|phone|mobile|s\.?\s*no|repair\s+details)/i.test(c) &&
      !looksLikeAddress(c)
    )
  })
  if (firstGoodLine) return stripDocumentLabels(cleanLine(firstGoodLine)).slice(0, 48)
  if (lower.includes('upi') || /paid\s+to/i.test(text)) return 'UPI payment'
  return 'Scanned bill'
}

function findDurationMonths(text: string): number | undefined {
  const lower = text.toLowerCase()
  const wordNum: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, twelve: 12, twentyfour: 24 }
  const directBefore = /(\d{1,2}|one|two|three|four|five|six|twelve)\s*[-\s]?\s*(year|years|yr|yrs|month|months|mon)\b[^.\n]{0,20}\b(?:warranty|guarantee|amc)\b/.exec(
    lower,
  )
  if (directBefore) {
    const n = wordNum[directBefore[1]] ?? Number(directBefore[1])
    if (Number.isFinite(n) && n > 0 && n <= 60) {
      return /year|yr/.test(directBefore[2]) ? n * 12 : n
    }
  }

  const directAfter = /\b(?:warranty|guarantee|amc)\b[^.\n]{0,24}(\d{1,2}|one|two|three|four|five|six|twelve)\s*[-\s]?\s*(year|years|yr|yrs|month|months|mon)\b/.exec(
    lower,
  )
  if (directAfter) {
    const n = wordNum[directAfter[1]] ?? Number(directAfter[1])
    if (Number.isFinite(n) && n > 0 && n <= 60) {
      return /year|yr/.test(directAfter[2]) ? n * 12 : n
    }
  }

  const generic = /(\d{1,2})\s*[-\s]?\s*(year|years|yr|yrs)\b/.exec(lower)
  if (generic) {
    const n = Number(generic[1])
    if (Number.isFinite(n) && n > 0 && n <= 15) return n * 12
  }
  return undefined
}

function findReturnDays(text: string): number | undefined {
  const m = /(\d{1,2})\s*[-\s]?\s*days?[^.\n]{0,20}(return|replacement|exchange)/i.exec(text)
  if (m) {
    const n = Number(m[1])
    if (n > 0 && n <= 90) return n
  }
  const m2 = /(return|replacement|exchange)[^.\n]{0,20}(\d{1,2})\s*days?/i.exec(text)
  if (m2) {
    const n = Number(m2[2])
    if (n > 0 && n <= 90) return n
  }
  return undefined
}

function detectCycle(text: string): 'weekly' | 'monthly' | 'quarterly' | 'yearly' {
  const lower = text.toLowerCase()
  if (/per\s*year|\/\s*year|annual|yearly|per\s*annum/.test(lower)) return 'yearly'
  if (/quarter/.test(lower)) return 'quarterly'
  if (/per\s*week|\/\s*week|weekly/.test(lower)) return 'weekly'
  return 'monthly'
}

function findDateNear(textRaw: string, keywords: RegExp): string | undefined {
  const text = normalizeOcrForParsing(textRaw)
  const segments = text.split(/\n|,|;/)
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]
    if (!keywords.test(seg)) continue
    const match = keywords.exec(seg)
    const after = match ? seg.slice(match.index) : seg
    const dates = extractDates(after)
    if (dates.length) return dates[0].iso
    const smushed = /\b(\d{8})\b/.exec(after)
    if (smushed) {
      const parsed = parseDateFlexible(smushed[1])
      if (parsed) return parsed
    }
    const nextSeg = segments[i + 1]
    if (nextSeg && nextSeg.trim().length <= 28) {
      const nextDates = extractDates(nextSeg)
      if (nextDates.length) return nextDates[0].iso
    }
  }
  return undefined
}

export function detectCategory(text: string): Category {
  const t = text.toLowerCase()
  if (/(gift\s*(card|voucher|code)|e[-\s]?gift|voucher\s+code|redeem\s+code)/.test(t)) return 'giftcard'
  if (/(insurance\s+policy|policy\s+(no|number)|premium\s+(due|amount)|health\s+insurance|life\s+insurance|term\s+plan|policy\s+period)/.test(t)) return 'insurance'
  if (/(\bamc\b|annual\s+maintenance|maintenance\s+(contract|plan|package)|extended\s+warranty\s+plan)/.test(t)) return 'amc'
  if (/(\bexp(?:iry|\.)?\s*(date)?\b|expires?|use\s+before)/.test(t) && /(tablet|capsule|syrup|medicine|mg\b|ml\b|ointment|drops|strip|batch\s*(no|number))/i.test(t)) return 'medicine'

  const hasStrongWarranty =
    /\b(warranty|guarantee|chassis\s*no|engine\s*no|serial\s*(no|number)|imei)\b/.test(t) &&
    !/\b(ott|netflix|spotify|prime\s+video|hotstar|youtube\s+premium|icloud|google\s+one)\b/.test(t)
  if (hasStrongWarranty) return 'warranty'

  if (/(subscription|auto\s*[-\s]?\s*renew|recurring\s+mandate|auto[-\s]?debit|monthly\s+plan|annual\s+plan|billed\s+(monthly|yearly)|free\s+trial|ott\b|membership.*(month|year))/.test(t)) return 'subscription'
  if (/(return\s+(window|policy)|replacement\s+policy|exchange\s+within|7[-\s]?day\s+return|10[-\s]?day\s+return|returns?\s+within)/.test(t)) return 'return'
  if (/(invoice|purchase\s+date|purchased|tax\s+invoice)/.test(t)) return 'warranty'
  if (/(bill\s+due|due\s+date|last\s+date|renewal|rent|electricity|water\s+bill|gas\s+bill|broadband|postpaid|dth|lic\b)/.test(t)) return 'renewal'
  if (/(₹|rs\.?|inr)/i.test(t) && /\b(paid\s+to|upi|transaction)\b/i.test(t)) return 'renewal'
  return 'warranty'
}

function extractLabeledId(text: string, labelRegex: RegExp): string | undefined {
  const m = new RegExp(`(?:${labelRegex.source})[\\s:|\\-_\\[\\],]{0,10}([A-Za-z0-9][A-Za-z0-9\\-\\/]{4,24})`, 'i').exec(text)
  const val = m?.[1]?.replace(/^[\[\]|]+|[\[\]|]+$/g, '').trim()
  if (!val || /^(date|name|no|number|hours|address)$/i.test(val)) return undefined
  return val
}

export function parseReceipt(textRaw: string, fallbackTitle = 'Scanned bill'): ParsedItemDraft {
  const raw = (textRaw || '').replace(/\r/g, '\n')
  const text = normalizeOcrForParsing(raw)
  const lines = text.split('\n').map(cleanLine).filter(Boolean)
  const category = detectCategory(text)
  const brand = guessBrand(text)
  const store = guessStore(text, lines)
  const amount = extractTotal(text)
  const allDates = extractDates(text)
  const today = todayISO()

  const purchaseDate =
    findDateNear(
      text,
      /(?:date\s+of\s+purchase|purchase\s+date|purchased|invoice\s+date|date\s+of\s+invoice|bill\s+date|order\s+date|sale\s+date|repair\s+date|dated)/i,
    ) ??
    findDateNear(text, /\b(?:date|dt|invoice)\b[\s:|\-]/i) ??
    allDates[0]?.iso ??
    today

  let expiryDate: string | undefined
  let cycle: ParsedItemDraft['cycle']
  let balance: number | undefined
  let code: string | undefined

  const futureDates = allDates.map((d) => d.iso).filter((d) => d > today).sort()
  const explicitExpiry =
    findDateNear(
      text,
      /(warranty\s*(valid)?\s*(till|upto|until|through|ends?)|covered\s+(till|until)|expir(y|es|ation)\s*(date)?|valid\s+(till|upto|until|through)|use\s+before|renewal\s+due|due\s+date|next\s+(auto[-\s]?debit|debit|renewal|billing|charge|payment))/i,
    ) ??
    futureDates.find((d) => d > purchaseDate)

  if (category === 'warranty') {
    const months = findDurationMonths(text)
    expiryDate = explicitExpiry ?? (months ? addMonths(purchaseDate, months) : addYears(purchaseDate, 1))
  } else if (category === 'return') {
    const days = findReturnDays(text) ?? 7
    expiryDate = explicitExpiry ?? addDays(purchaseDate, days)
  } else if (category === 'subscription') {
    cycle = detectCycle(text)
    expiryDate =
      findDateNear(text, /(next\s+(auto[-\s]?debit|debit|renewal|billing|charge|payment|due)|renews?\s+on|valid\s+till|due\s+date)/i) ??
      futureDates[0] ??
      (cycle === 'yearly' ? addYears(purchaseDate, 1) : cycle === 'weekly' ? addDays(purchaseDate, 7) : cycle === 'quarterly' ? addMonths(purchaseDate, 3) : addMonths(purchaseDate, 1))
  } else if (category === 'giftcard') {
    expiryDate = explicitExpiry ?? (futureDates[0] ?? addMonths(purchaseDate, 6))
    const codeMatch = /(?:gift\s*card\s*)?(?:code|pin|voucher\s*no\.?)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\-]{5,19})/i.exec(text)
    if (codeMatch) code = codeMatch[1].toUpperCase()
    const balMatch = /(?:balance|available|remaining|value)\s*[:\-]?\s*(?:₹|rs\.?|inr)?\s*([\d][\d,]*(?:\.\d{1,2})?)/i.exec(text)
    if (balMatch) balance = parseMoneyToken(balMatch[1])
  } else if (category === 'medicine') {
    expiryDate = explicitExpiry ?? (futureDates[0] ?? addMonths(purchaseDate, 12))
  } else {
    expiryDate = explicitExpiry ?? (futureDates[0] ?? addMonths(purchaseDate, 12))
  }

  const serialId =
    extractLabeledId(text, /\b(?:serial\s*(?:no\.?|number|#)|s\/n|imei(?:\s*(?:no\.?|number))?|sr\.?\s*no\.?)\b/) ??
    extractLabeledId(text, /\bchassis\s*(?:no\.?|number)\b/) ??
    extractLabeledId(text, /\bengine\s*(?:no\.?|number)\b/) ??
    extractLabeledId(text, /\b(?:registration|reg\.?)\s*(?:no\.?|number)\b/) ??
    extractLabeledId(text, /\b(?:repair\s+)?invoice\s*(?:no\.?|number)\b/)

  const extraNotes: string[] = []
  const invoiceNo = extractLabeledId(text, /\b(?:repair\s+)?invoice\s*(?:no\.?|number)\b/)
  const regNo = extractLabeledId(text, /\bregistration\s*(?:no\.?|number)?\b/)
  const engineNo = extractLabeledId(text, /\bengine\s*(?:no\.?|number)\b/)
  const saleDate = findDateNear(text, /\bsale\s+date\b/i)
  if (invoiceNo && invoiceNo !== serialId) extraNotes.push(`Invoice No: ${invoiceNo}`)
  if (regNo && regNo !== serialId) extraNotes.push(`Reg No: ${regNo}`)
  if (engineNo && engineNo !== serialId) extraNotes.push(`Engine No: ${engineNo}`)
  if (saleDate && saleDate !== purchaseDate) extraNotes.push(`Sale Date: ${saleDate}`)

  const emailMatch = /[\w.+-]+@[\w-]+\.[\w.]{2,}/.exec(text)
  const phoneMatch =
    /(?:customer\s*care|helpline|support|toll\s*free|contact(?:\s*us)?|call\s*us|call|phone)\s*[:\-]?\s*((?:\+?91[\s\-]?)?(?:1800[\s\-]?\d{3}[\s\-]?\d{3,4}|[6-9]\d{9}|0\d{2,4}[\s\-]?\d{6,8}))/i.exec(
      text,
    )

  const titleBase = guessTitle(text, lines, category, store, brand)
  const title = titleBase === 'Scanned bill' && fallbackTitle ? fallbackTitle : titleBase

  return {
    title,
    category,
    brand,
    store,
    amount,
    purchaseDate,
    expiryDate,
    cycle,
    balance,
    code,
    serial: serialId,
    supportPhone: phoneMatch?.[1],
    supportEmail: emailMatch?.[0],
    notes: extraNotes.length ? extraNotes.join(' | ') : undefined,
    redFlags: detectRedFlags(raw),
    ocrText: raw.trim(),
  }
}

/* ------------------------------------------------------------------ */
/* Transaction parsing                                                 */
/* ------------------------------------------------------------------ */

const NON_MERCHANT = /^(total|opening\s+balance|closing\s+balance|balance|b\/f|c\/f|carried\s+forward|brought\s+forward|statement|page\s+\d)/i

function cleanMerchant(raw: string): string {
  let s = raw
    .replace(/\b(?:upi|neft|imps|ach|pos|atm|card|dr|cr|debit|credit|by|to|from)\b[\/:\-\s]*/gi, ' ')
    .replace(/[\/|]{1,}[A-Za-z0-9]{2,}/g, ' ')
    .replace(/\b\d{6,}\b/g, ' ')
    .replace(/[^A-Za-z\u0900-\u097F&.\-\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (s.length > 40) s = s.slice(0, 40).trim()
  return s || 'Payment'
}

function extractLineType(line: string, fallback: 'debit' | 'credit' = 'debit'): 'debit' | 'credit' {
  if (/\b(cr|credit|refund(ed)?|reversal|cashback)\b/i.test(line)) return 'credit'
  if (/\b(dr|debit|withdrawn|withdrawal|paid|purchase)\b/i.test(line)) return 'debit'
  return fallback
}

export function parseTransactionsFromText(textRaw: string, source?: { id: string; name: string }): Transaction[] {
  const text = normalizeOcrForParsing(textRaw)
  const results: Transaction[] = []
  const dateAtStart = new RegExp(`^\\s*(${DATE_REGEX_SOURCE})`, 'i')
  for (const rawLine of text.split('\n')) {
    const line = cleanLine(rawLine)
    if (line.length < 8) continue
    if (NON_MERCHANT.test(line)) continue
    const dm = dateAtStart.exec(line)
    if (!dm) continue
    const date = parseDateFlexible(dm[1])
    if (!date) continue
    const rest = line.slice(dm[0].length).trim()
    const amountMatches = [...rest.matchAll(/(?:₹|rs\.?|inr)?\s*(-?\d[\d,]*(?:\.\d{1,2})?)/gi)]
      .map((m) => ({ raw: m[0], value: parseMoneyToken(m[1]), index: m.index ?? 0 }))
      .filter((m) => m.value !== undefined && m.value > 0 && !/^\d{1,2}$/.test(m.raw.replace(/[₹,\s]/gi, '').replace(/rs\.?|inr/gi, '')))
    if (amountMatches.length === 0) continue
    const hasDecimal = amountMatches.some((m) => /\.\d{1,2}\b/.test(m.raw))
    const hasMarker = /\b(dr|cr|debit|credit)\b/i.test(rest)
    if (!hasDecimal && !hasMarker) continue
    const chosen = amountMatches[amountMatches.length - 1]
    if (!chosen.value) continue
    let merchantRaw = rest.slice(0, chosen.index)
    merchantRaw = merchantRaw.replace(/[₹|]/g, ' ').replace(/\b\d{1,2}:\d{2}(:\d{2})?\b/g, ' ')
    const merchant = cleanMerchant(merchantRaw)
    if (merchant === 'Payment' && /(total|subtotal)/i.test(rest)) continue
    const type = /\bcr\b|\bcredit\b|refund|received\b|reversal|cashback/i.test(rest.slice(chosen.index)) ? 'credit' : extractLineType(rest)
    results.push({
      id: `${source?.id ?? 'txt'}-${results.length}-${date}`,
      date,
      merchant,
      amount: chosen.value,
      type,
      sourceDocId: source?.id,
      sourceName: source?.name,
    })
  }
  if (results.length === 0) {
    const upi = parseUPIScreenshot(text, source)
    if (upi.length) return upi
  }
  return results
}

export function parseUPIScreenshot(textRaw: string, source?: { id: string; name: string }): Transaction[] {
  const text = normalizeOcrForParsing(textRaw)
  if (!/\b(upi|phonepe|google\s*pay|gpay|paytm|bhim|transaction\s+(successful|id)|paid\s+to|sent\s+to|received\s+from)\b/i.test(text)) {
    return []
  }
  const amounts = [...text.matchAll(/(?:₹|rs\.?|inr)\s*([\d][\d,]*(?:\.\d{1,2})?)/gi)]
    .map((m) => parseMoneyToken(m[1]))
    .filter((n): n is number => !!n && n > 0)
  if (!amounts.length) return []
  const amount = Math.max(...amounts)
  const dates = extractDates(text)
  const date = dates[0]?.iso ?? todayISO()
  let merchant = 'UPI payment'
  const mm = /(?:paid\s+to|sent\s+to|received\s+from|to)\s+([A-Za-z][A-Za-z0-9&.\s]{2,40})/i.exec(text)
  if (mm) merchant = mm[1].split('\n')[0].replace(/\s+/g, ' ').trim().slice(0, 40)
  const type: 'debit' | 'credit' = /(received\s+from|credited|money\s+received)/i.test(text) ? 'credit' : 'debit'
  return [
    {
      id: `${source?.id ?? 'upi'}-0-${date}`,
      date,
      merchant,
      amount,
      type,
      sourceDocId: source?.id,
      sourceName: source?.name,
    },
  ]
}

export function parseTransactionsFromRows(rows: unknown[][], source?: { id: string; name: string }): Transaction[] {
  if (!rows.length) return []
  const normalized = rows.map((r) => (r ?? []).map((c) => (c == null ? '' : c)))
  let headerIdx = -1
  let cols: { date?: number; merchant?: number; amount?: number; debit?: number; credit?: number; type?: number } = {}
  for (let i = 0; i < Math.min(normalized.length, 20); i++) {
    const cells = normalized[i].map((c) => String(c).toLowerCase().trim())
    const find = (terms: string[]) => cells.findIndex((c) => terms.some((t) => c.includes(t)))
    const date = find(['txn date', 'transaction date', 'value date', 'date'])
    const amount = find(['amount', 'amt'])
    const debit = find(['debit', 'withdrawal', 'withdraw', 'paid out', 'dr'])
    const credit = find(['credit', 'deposit', 'paid in', 'cr'])
    const merchant = find(['narration', 'description', 'particulars', 'details', 'merchant', 'payee', 'remarks', 'name'])
    const type = find(['type', 'd/c', 'dr/cr'])
    if (date !== -1 && (amount !== -1 || debit !== -1 || credit !== -1)) {
      headerIdx = i
      cols = {
        date,
        merchant: merchant !== -1 ? merchant : undefined,
        amount: amount !== -1 ? amount : undefined,
        debit: debit !== -1 ? debit : undefined,
        credit: credit !== -1 ? credit : undefined,
        type: type !== -1 ? type : undefined,
      }
      break
    }
  }
  const results: Transaction[] = []
  const addRow = (dateVal: unknown, merchantVal: string, amountVal: number, type: 'debit' | 'credit') => {
    const date = parseDateFromCell(dateVal)
    if (!date || !(amountVal > 0)) return
    results.push({
      id: `${source?.id ?? 'sheet'}-${results.length}-${date}`,
      date,
      merchant: cleanMerchant(merchantVal || 'Payment'),
      amount: Math.round(amountVal * 100) / 100,
      type,
      sourceDocId: source?.id,
      sourceName: source?.name,
    })
  }
  if (headerIdx !== -1) {
    const dateCol = cols.date ?? 0
    for (let i = headerIdx + 1; i < normalized.length; i++) {
      const row = normalized[i]
      if (!row || row.every((c) => String(c).trim() === '')) continue
      const merchantVal = cols.merchant !== undefined ? String(row[cols.merchant] ?? '') : ''
      if (NON_MERCHANT.test(merchantVal.trim())) continue
      let amount = 0
      let type: 'debit' | 'credit' = 'debit'
      if (cols.debit !== undefined && Number(String(row[cols.debit]).replace(/[^\d.\-]/g, '')) > 0) {
        amount = Number(String(row[cols.debit]).replace(/[^\d.\-]/g, ''))
        type = 'debit'
      } else if (cols.credit !== undefined && Number(String(row[cols.credit]).replace(/[^\d.\-]/g, '')) > 0) {
        amount = Number(String(row[cols.credit]).replace(/[^\d.\-]/g, ''))
        type = 'credit'
      } else if (cols.amount !== undefined) {
        const rawAmt = String(row[cols.amount] ?? '')
        amount = Math.abs(Number(rawAmt.replace(/[^\d.\-]/g, '')))
        const t = (cols.type !== undefined ? String(row[cols.type] ?? '') : '') + ' ' + rawAmt + ' ' + merchantVal
        type = /(^|\b)(cr|credit)\b|refund|received/i.test(t) || rawAmt.trim().startsWith('+') ? 'credit' : 'debit'
      }
      if (amount > 0) addRow(row[dateCol], merchantVal, amount, type)
    }
  } else {
    for (const row of normalized) {
      const dateCell = row.find((c) => parseDateFromCell(c) !== undefined && String(c).trim() !== '')
      if (!dateCell) continue
      const nums = row
        .map((c) => (typeof c === 'number' ? c : Number(String(c).replace(/[₹,\s]/g, ''))))
        .filter((n) => Number.isFinite(n) && n > 1)
      if (!nums.length) continue
      const amountVal = nums[nums.length - 1]
      const merchantCell = row.find((c) => typeof c === 'string' && /[A-Za-z]{3,}/.test(c) && parseDateFromCell(c) === undefined)
      addRow(dateCell, String(merchantCell ?? ''), amountVal, 'debit')
    }
  }
  return results
}

export function looksLikeStatement(text: string, txCount: number, fileKind: 'image' | 'pdf' | 'sheet'): boolean {
  if (fileKind === 'sheet' && txCount > 0) return true
  if (txCount >= 2) return true
  if (txCount >= 1 && /(account\s*(no|number)|statement\s+(of|period)|opening\s+balance|closing\s+balance|transaction\s+history|upi\s+transaction)/i.test(text)) return true
  if (txCount >= 1 && /\b(phonepe|google\s*pay|gpay|paytm|bhim|upi\s+lite|transaction\s+successful)\b/i.test(text)) return true
  return false
}