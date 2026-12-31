const TZ = 'Europe/London'

const timeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ,
  hour: '2-digit',
  minute: '2-digit',
})

const dateFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
})

const dateTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
})

const monthFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ,
  month: 'long',
  year: 'numeric',
})

const isoDateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: TZ })

const londonPartsFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
})

const WEEKDAY_MAP: Record<string, number> = {
  Mon: 0,
  Tue: 1,
  Wed: 2,
  Thu: 3,
  Fri: 4,
  Sat: 5,
  Sun: 6,
}

export function formatTime(isoOrMs: string | number): string {
  return timeFormatter.format(new Date(isoOrMs))
}

export function formatDate(isoOrMs: string | number): string {
  return dateFormatter.format(new Date(isoOrMs))
}

export function formatDateTime(isoOrMs: string | number): string {
  return dateTimeFormatter.format(new Date(isoOrMs))
}

export function formatMonthLabel(yyyyMm: string): string {
  return monthFormatter.format(new Date(`${yyyyMm}-01T12:00:00Z`))
}

export function penceToPounds(pence: number, decimals?: number): string {
  if (!Number.isFinite(pence)) return '£0.00'
  const sign = pence < 0 ? '-' : ''
  const absPounds = Math.abs(pence) / 100
  const dp = decimals ?? (absPounds < 500 ? 2 : 0)
  const formatted = absPounds.toLocaleString('en-GB', {
    minimumFractionDigits: dp,
    maximumFractionDigits: dp,
  })
  return `${sign}£${formatted}`
}

export function formatPrice(pencePerKwh: number): string {
  return `${pencePerKwh.toFixed(1)}p`
}

export function formatKwh(kwh: number): string {
  if (kwh >= 100) return `${kwh.toFixed(0)} kWh`
  if (kwh >= 10) return `${kwh.toFixed(1)} kWh`
  return `${kwh.toFixed(2)} kWh`
}

export function localDateString(isoOrDate: string | Date): string {
  return isoDateFormatter.format(typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate)
}

/**
 * Return Europe/London hour (0-23) and day-of-week (0=Mon..6=Sun) for any instant,
 * independent of the viewer's browser timezone.
 */
export function londonHourAndDow(epochMs: number): { hour: number; dow: number } {
  const parts = londonPartsFormatter.formatToParts(new Date(epochMs))
  let hour = 0
  let dow = 0
  for (const p of parts) {
    if (p.type === 'hour') hour = Number(p.value) % 24
    else if (p.type === 'weekday') dow = WEEKDAY_MAP[p.value] ?? 0
  }
  return { hour, dow }
}

/**
 * Return the exact UTC epoch ms for midnight (00:00) of a Europe/London
 * YYYY-MM-DD calendar date. Handles both GMT and BST accurately.
 */
export function londonMidnightMsForDate(yyyyMmDd: string): number {
  const [y, m, d] = yyyyMmDd.split('-').map(Number)
  // Start with UTC midnight of that calendar date, then subtract London's offset
  // at that instant (0h in GMT, +1h in BST). Iterate once to handle DST boundaries.
  let guess = Date.UTC(y, m - 1, d, 0, 0, 0)
  for (let i = 0; i < 2; i++) {
    const parts = londonPartsFormatter.formatToParts(new Date(guess))
    const vals: Record<string, number> = {}
    for (const p of parts) {
      if (p.type === 'year' || p.type === 'month' || p.type === 'day' || p.type === 'hour' || p.type === 'minute' || p.type === 'second') {
        vals[p.type] = Number(p.value)
      }
    }
    const localAsUtc = Date.UTC(vals.year, vals.month - 1, vals.day, vals.hour % 24, vals.minute, vals.second)
    const targetAsUtc = Date.UTC(y, m - 1, d, 0, 0, 0)
    const diff = localAsUtc - targetAsUtc
    if (diff === 0) break
    guess -= diff
  }
  return guess
}

/**
 * Return [startMs, endMs) in UTC ms spanning the Europe/London calendar day
 * offset by `dayOffset` days from `referenceDate` (0 = today, 1 = tomorrow).
 * Correctly produces 23h/25h spans on UK clock-change days.
 */
export function londonDayBoundsMs(
  referenceDate: Date = new Date(),
  dayOffset = 0,
): { startMs: number; endMs: number } {
  const baseDateStr = localDateString(referenceDate)
  const [y, m, d] = baseDateStr.split('-').map(Number)
  const startDate = new Date(Date.UTC(y, m - 1, d + dayOffset))
  const endDate = new Date(Date.UTC(y, m - 1, d + dayOffset + 1))
  const fmt = (dt: Date) =>
    `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`
  return {
    startMs: londonMidnightMsForDate(fmt(startDate)),
    endMs: londonMidnightMsForDate(fmt(endDate)),
  }
}
