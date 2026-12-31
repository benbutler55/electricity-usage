import { useEffect } from 'react'
import { usePrices } from '../../hooks/usePrices'
import { useData, refreshAllData, useRefreshing } from '../../hooks/useData'
import { useNow } from '../../hooks/useNow'
import type { MetaData } from '../../types/data'
import { PriceBadge } from '../shared/PriceBadge'
import { formatTime } from '../../lib/formatters'

const STALE_AFTER_MS = 4 * 60 * 60 * 1000 // 4 hours (> 2× the 2h fetch cadence)

function formatCountdown(targetMs: number, nowMs: number): string {
  const mins = Math.max(1, Math.ceil((targetMs - nowMs) / 60_000))
  if (mins < 60) return `in ${mins}m`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return m ? `in ${h}h ${m}m` : `in ${h}h`
}

export function StatusBar() {
  const { data: prices } = usePrices()
  const { data: meta } = useData<MetaData>('./data/meta.json')
  const now = useNow(30_000)
  const refreshing = useRefreshing()

  const nowMs = now.getTime()
  const currentSlot = prices?.slots.find(s =>
    new Date(s.valid_from).getTime() <= nowMs && nowMs < new Date(s.valid_to).getTime()
  )
  const nextSlot = prices?.slots.find(s => new Date(s.valid_from).getTime() > nowMs)

  // Keep browser tab title showing the live Agile price
  useEffect(() => {
    if (currentSlot) {
      document.title = `⚡ ${currentSlot.value_inc_vat.toFixed(1)}p · Electricity`
    } else {
      document.title = 'Electricity Dashboard'
    }
  }, [currentSlot])

  const fetchedMs = prices?.fetched_at ? new Date(prices.fetched_at).getTime() : null
  const ageMs = fetchedMs ? nowMs - fetchedMs : 0
  const isStale = fetchedMs !== null && ageMs > STALE_AFTER_MS
  const ageHours = Math.floor(ageMs / 3_600_000)

  return (
    <header className="sticky top-0 z-20 bg-slate-900/95 backdrop-blur border-b border-slate-800">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3">
          <span className="text-slate-100 font-semibold text-lg">⚡ Electricity</span>
          {meta && (
            <span className="text-xs text-slate-500 hidden md:inline font-mono">{meta.tariff_code}</span>
          )}
        </div>

        <div className="flex items-center gap-4 sm:gap-6 flex-wrap">
          {currentSlot ? (
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-400">Now</span>
              <PriceBadge pencePerKwh={currentSlot.value_inc_vat} size="lg" />
            </div>
          ) : (
            <span className="text-slate-500 text-sm">Price unavailable</span>
          )}

          {nextSlot && (
            <div className="hidden sm:flex items-center gap-2">
              <span className="text-xs text-slate-400">
                Next {formatTime(nextSlot.valid_from)} ({formatCountdown(new Date(nextSlot.valid_from).getTime(), nowMs)})
              </span>
              <PriceBadge pencePerKwh={nextSlot.value_inc_vat} />
            </div>
          )}

          {prices && (
            isStale ? (
              <span
                className="text-xs text-amber-400 bg-amber-900/30 border border-amber-800/50 px-2 py-0.5 rounded"
                title={`Last fetched at ${formatTime(prices.fetched_at)}. Scheduled fetch may have been temporarily blocked by Octopus API.`}
              >
                ⚠ {ageHours}h old
              </span>
            ) : (
              <span className="text-xs text-slate-500">
                Updated {formatTime(prices.fetched_at)}
              </span>
            )
          )}

          <button
            type="button"
            onClick={() => void refreshAllData()}
            disabled={refreshing}
            className="text-xs text-slate-400 hover:text-slate-200 disabled:opacity-50 transition-colors px-2.5 py-1 rounded border border-slate-700 hover:border-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/60 cursor-pointer"
            title="Re-fetch dashboard data"
          >
            <span className={refreshing ? 'inline-block animate-spin' : ''}>↺</span>{' '}
            {refreshing ? 'Refreshing' : 'Refresh'}
          </button>
        </div>
      </div>
    </header>
  )
}
