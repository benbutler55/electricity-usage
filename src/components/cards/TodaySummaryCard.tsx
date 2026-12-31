import { usePrices } from '../../hooks/usePrices'
import { useConsumption } from '../../hooks/useConsumption'
import { useDaily } from '../../hooks/useDaily'
import { useNow } from '../../hooks/useNow'
import { StatTile } from '../shared/StatTile'
import { LoadingSpinner } from '../shared/LoadingSpinner'
import { penceToPounds, formatPrice, formatKwh, localDateString, formatTime, formatDate } from '../../lib/formatters'
import { tierTextClass } from '../../lib/priceColour'

export function TodaySummaryCard() {
  const { data: prices, loading: pl } = usePrices()
  const { data: consumption, loading: cl } = useConsumption()
  const { data: daily, loading: dl } = useDaily()
  const now = useNow(60_000)

  if (pl || cl || dl) return <LoadingSpinner heightClass="h-36" />

  const nowMs = now.getTime()
  const todayStr = localDateString(now)

  const todayConsumption = consumption?.slots.filter(
    s => localDateString(s.interval_start) === todayStr
  ) ?? []

  const allPrices = prices?.slots ?? []
  const priceMap = new Map(allPrices.map(s => [new Date(s.valid_from).toISOString(), s.value_inc_vat]))

  const completedSlots = todayConsumption.filter(s => new Date(s.interval_end).getTime() <= nowMs)
  const costSoFar = completedSlots.reduce((acc, s) => {
    return acc + s.consumption * (priceMap.get(new Date(s.interval_start).toISOString()) ?? 0)
  }, 0)
  const kwhToday = todayConsumption.reduce((acc, s) => acc + s.consumption, 0)

  // Most recent complete day from daily.json (used as fallback when today has no data yet)
  const completeDays = daily?.days.filter(d => d.complete) ?? []
  const latestDay = completeDays[completeDays.length - 1] ?? null
  const hasTodayData = todayConsumption.length > 0

  const activeCost = hasTodayData ? costSoFar : (latestDay?.cost_pence ?? 0)
  const activeKwh = hasTodayData ? kwhToday : (latestDay?.kwh ?? 0)
  const avgRate = activeKwh > 0 ? activeCost / activeKwh : null

  // Cheapest upcoming slot
  const upcoming = allPrices.filter(s => new Date(s.valid_from).getTime() > nowMs)
  const cheapest = upcoming.length > 0
    ? upcoming.reduce((a, b) => a.value_inc_vat < b.value_inc_vat ? a : b)
    : null
  const cheapestIsTomorrow = cheapest ? localDateString(cheapest.valid_from) !== todayStr : false

  const heading = hasTodayData
    ? 'Today'
    : latestDay
      ? `Latest · ${formatDate(`${latestDay.date}T12:00:00Z`)}`
      : 'Today'

  return (
    <div className="bg-slate-800 rounded-xl p-5 border border-slate-700">
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <h2 className="text-sm font-medium text-slate-400 uppercase tracking-wide">{heading}</h2>
        {!hasTodayData && (
          <span className="text-xs text-slate-500">Today&apos;s meter data arrives ~24–48h later</span>
        )}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatTile
          label={hasTodayData ? 'Unit cost so far' : 'Unit cost'}
          value={hasTodayData
            ? (completedSlots.length ? penceToPounds(costSoFar) : '—')
            : (latestDay ? penceToPounds(latestDay.cost_pence) : '—')}
          sub={
            hasTodayData && completedSlots.length
              ? `${completedSlots.length} slots${avgRate !== null ? ` · avg ${formatPrice(avgRate)}/kWh` : ''}`
              : avgRate !== null
                ? `avg ${formatPrice(avgRate)}/kWh (excl. SC)`
                : undefined
          }
        />
        <StatTile
          label="Consumed"
          value={hasTodayData
            ? (todayConsumption.length ? formatKwh(kwhToday) : '—')
            : (latestDay ? formatKwh(latestDay.kwh) : '—')}
        />
        {cheapest ? (
          <div className="flex flex-col gap-1">
            <span className="text-xs text-slate-400 uppercase tracking-wide">Cheapest upcoming</span>
            <span className={`text-2xl font-bold tabular-nums ${tierTextClass(cheapest.value_inc_vat)}`}>
              {formatPrice(cheapest.value_inc_vat)}
            </span>
            <span className="text-xs text-slate-500">
              {cheapestIsTomorrow ? 'Tomorrow ' : ''}{formatTime(cheapest.valid_from)}
            </span>
          </div>
        ) : (
          <StatTile label="Cheapest upcoming" value="—" />
        )}
      </div>
    </div>
  )
}
