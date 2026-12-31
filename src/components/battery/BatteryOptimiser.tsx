import { useState } from 'react'
import { usePrices } from '../../hooks/usePrices'
import { useData } from '../../hooks/useData'
import { useNow } from '../../hooks/useNow'
import type { HeatmapData, BatteryCatalog, BatteryProduct, TariffComparisonData } from '../../types/data'
import { LoadingSpinner } from '../shared/LoadingSpinner'
import { ErrorBanner } from '../shared/ErrorBanner'
import { formatTime, penceToPounds, londonDayBoundsMs } from '../../lib/formatters'
import { tierColour } from '../../lib/priceColour'
import {
  scheduleSlots,
  comparisonSavings,
  representativeComparisonDay,
  sliceToDay,
  expandToHalfHours,
  peakDemandKw,
  assessOutputPower,
  ROUND_TRIP_EFFICIENCY,
} from '../../lib/agileZones'
import type { ScheduledSlot } from '../../lib/agileZones'

const ACTION_COLOUR: Record<string, string> = {
  charge: '#22c55e',
  discharge: '#ef4444',
  normal: '#334155',
}
const ACTION_LABEL: Record<string, string> = {
  charge: 'Charge from grid',
  discharge: 'Run from battery',
  normal: 'Grid as normal',
}

function groupConsecutive(scheduled: ReturnType<typeof scheduleSlots>, action: string) {
  const filtered = scheduled.filter(s => s.action === action)
  if (filtered.length === 0) return []
  const groups: { from: string; to: string; avgPrice: number }[] = []
  let current = { from: filtered[0].slot.valid_from, to: filtered[0].slot.valid_to, prices: [filtered[0].slot.value_inc_vat] }
  for (let i = 1; i < filtered.length; i++) {
    if (filtered[i - 1].slot.valid_to === filtered[i].slot.valid_from) {
      current.to = filtered[i].slot.valid_to
      current.prices.push(filtered[i].slot.value_inc_vat)
    } else {
      groups.push({ from: current.from, to: current.to, avgPrice: current.prices.reduce((a, b) => a + b, 0) / current.prices.length })
      current = { from: filtered[i].slot.valid_from, to: filtered[i].slot.valid_to, prices: [filtered[i].slot.value_inc_vat] }
    }
  }
  groups.push({ from: current.from, to: current.to, avgPrice: current.prices.reduce((a, b) => a + b, 0) / current.prices.length })
  return groups
}

/**
 * Price timeline + charge/discharge window lists for one tariff's schedule.
 * Supports hover and tap inspection for each half-hour bar.
 */
function ScheduleView({ title, scheduled }: { title: string; scheduled: ScheduledSlot[] }) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null)
  const chargeGroups = groupConsecutive(scheduled, 'charge')
  const dischargeGroups = groupConsecutive(scheduled, 'discharge')

  const prices = scheduled.map(s => s.slot.value_inc_vat)
  const minP = prices.length ? Math.min(...prices) : 0
  const maxP = prices.length ? Math.max(...prices) : 1
  const priceRange = maxP - minP || 1
  const activeSlot = activeIdx !== null ? scheduled[activeIdx] : null

  return (
    <div className="mb-6">
      <div className="flex items-center justify-between gap-2 mb-2 min-h-[20px]">
        <p className="text-xs font-semibold text-slate-300 uppercase tracking-wide">{title}</p>
        {activeSlot && (
          <span className="text-xs text-slate-300 tabular-nums">
            {formatTime(activeSlot.slot.valid_from)}–{formatTime(activeSlot.slot.valid_to)} ·{' '}
            <strong>{activeSlot.slot.value_inc_vat.toFixed(1)}p</strong> · {ACTION_LABEL[activeSlot.action]}
          </span>
        )}
      </div>

      {/* Price timeline */}
      <div className="mb-4" onMouseLeave={() => setActiveIdx(null)}>
        <div className="flex gap-0.5 h-16 items-end">
          {scheduled.map(({ slot, action }, i) => {
            const heightPct = 20 + ((slot.value_inc_vat - minP) / priceRange) * 80
            const colour = action !== 'normal' ? ACTION_COLOUR[action] : tierColour(slot.value_inc_vat)
            const isHovered = activeIdx === i
            return (
              <button
                key={i}
                type="button"
                aria-label={`${formatTime(slot.valid_from)} ${slot.value_inc_vat.toFixed(1)}p ${ACTION_LABEL[action]}`}
                className={`flex-1 rounded-sm cursor-pointer transition-opacity focus:outline-none ${
                  isHovered ? 'ring-1 ring-white' : ''
                }`}
                style={{
                  height: `${heightPct}%`,
                  backgroundColor: colour,
                  opacity: isHovered ? 1 : action === 'normal' ? 0.4 : 0.9,
                }}
                onMouseEnter={() => setActiveIdx(i)}
                onFocus={() => setActiveIdx(i)}
                onClick={() => setActiveIdx(prev => (prev === i ? null : i))}
                title={`${formatTime(slot.valid_from)} · ${slot.value_inc_vat.toFixed(1)}p · ${ACTION_LABEL[action]}`}
              />
            )
          })}
        </div>
        <div className="flex justify-between mt-1 text-xs text-slate-600">
          {[0, 6, 12, 18, 23].map(i => (
            <span key={i}>{scheduled[Math.min(i * 2, scheduled.length - 1)]
              ? formatTime(scheduled[Math.min(i * 2, scheduled.length - 1)].slot.valid_from) : ''}</span>
          ))}
        </div>
      </div>

      <div className="flex gap-4 mb-5 text-xs text-slate-400 flex-wrap">
        <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm bg-green-500" /> Charge window</span>
        <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm bg-red-500" /> Discharge window</span>
        <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm bg-slate-600" /> Grid as normal</span>
      </div>

      {/* Charge/discharge times */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <p className="text-xs font-medium text-green-400 uppercase tracking-wide mb-2">Charge windows</p>
          {chargeGroups.length === 0
            ? <p className="text-xs text-slate-500">No data</p>
            : chargeGroups.map((g, i) => (
              <div key={i} className="flex justify-between items-center py-1.5 border-b border-slate-700/50">
                <span className="text-sm text-slate-300 tabular-nums">{formatTime(g.from)} – {formatTime(g.to)}</span>
                <span className="text-sm font-semibold text-green-400 tabular-nums">{g.avgPrice.toFixed(1)}p/kWh</span>
              </div>
            ))}
        </div>
        <div>
          <p className="text-xs font-medium text-red-400 uppercase tracking-wide mb-2">Avoid grid (discharge)</p>
          {dischargeGroups.length === 0
            ? <p className="text-xs text-slate-500">No data</p>
            : dischargeGroups.map((g, i) => (
              <div key={i} className="flex justify-between items-center py-1.5 border-b border-slate-700/50">
                <span className="text-sm text-slate-300 tabular-nums">{formatTime(g.from)} – {formatTime(g.to)}</span>
                <span className="text-sm font-semibold text-red-400 tabular-nums">{g.avgPrice.toFixed(1)}p/kWh</span>
              </div>
            ))}
        </div>
      </div>
    </div>
  )
}

export function BatteryOptimiser() {
  const { data: prices, loading, error } = usePrices()
  const { data: heatmap } = useData<HeatmapData>('./data/heatmap.json')
  const { data: catalog } = useData<BatteryCatalog>('./data/batteries.json')
  const { data: tariffComparison } = useData<TariffComparisonData>('./data/tariff_comparison.json')
  const now = useNow(60_000)
  const [selectedId, setSelectedId] = useState('givenergy-all-in-one')

  if (loading) return <LoadingSpinner heightClass="h-96" />
  if (error || !prices) return <ErrorBanner />

  const nowMs = now.getTime()
  const tomorrowStartMs = londonDayBoundsMs(now, 1).startMs

  const tomorrowSlots = prices.slots.filter(s => new Date(s.valid_from).getTime() >= tomorrowStartMs)
  const todayRemaining = prices.slots.filter(s => new Date(s.valid_from).getTime() >= nowMs)
  const targetSlots = tomorrowSlots.length >= 24 ? tomorrowSlots : todayRemaining
  const usingTomorrow = tomorrowSlots.length >= 24

  const batteries: BatteryProduct[] = catalog?.batteries ?? []
  const selected = batteries.find(b => b.id === selectedId) ?? batteries[0]

  const peakKw = peakDemandKw(heatmap?.cells)
  const outputVerdict = selected ? assessOutputPower(selected.output_kw, peakKw) : null

  const cosySlotsRaw = tariffComparison?.tariffs.find(t => t.id === 'cosy')?.slots ?? []
  const cmpWindow = representativeComparisonDay(prices.slots)

  // Compute representative-day savings as fallback + for charge/discharge rate details;
  // prefer 30-day actual backtest (`b.backtest_30d`) for monthly saving & payback when present.
  const allSavings = batteries.map(b => {
    const repSavings = comparisonSavings(
      prices.slots,
      cmpWindow,
      b.kwh,
      heatmap?.cells,
      b.charge_rate_kw,
      b.efficiency,
      b.output_kw,
    )
    const repCosy = cosySlotsRaw.length > 0
      ? comparisonSavings(cosySlotsRaw, cmpWindow, b.kwh, heatmap?.cells, b.charge_rate_kw, b.efficiency, b.output_kw)
      : null
    const bt = b.backtest_30d ?? null
    const dailyPence = bt ? bt.agile_avg_daily_pence : repSavings.dailyPence
    const monthlyPence = bt ? bt.agile_monthly_pence : repSavings.monthlyPence
    const effectiveKwh = bt ? bt.agile_avg_kwh : repSavings.effectiveKwh
    const cosyMonthlyPence = bt?.cosy_monthly_pence != null
      ? bt.cosy_monthly_pence
      : (repCosy ? repCosy.monthlyPence : null)
    const totalCost = b.price_gbp + b.install_gbp
    const paybackYears = monthlyPence > 0 ? totalCost / (monthlyPence / 100) / 12 : null
    const cosyPaybackYears = cosyMonthlyPence && cosyMonthlyPence > 0
      ? totalCost / (cosyMonthlyPence / 100) / 12
      : null
    return {
      battery: b,
      repSavings,
      backtestDays: bt?.basis_days ?? null,
      dailyPence,
      monthlyPence,
      effectiveKwh,
      cosyMonthlyPence,
      paybackYears,
      cosyPaybackYears,
    }
  })

  const hasBacktest = allSavings.some(r => r.backtestDays !== null)
  const backtestDays = allSavings.find(r => r.backtestDays !== null)?.backtestDays ?? null

  const bestWholeHomeId = allSavings
    .filter(r => r.battery.whole_home && r.paybackYears !== null)
    .reduce<(typeof allSavings)[number] | null>(
      (best, r) => (!best || (r.paybackYears! < best.paybackYears!) ? r : best),
      null,
    )?.battery.id ?? null

  const selectedRow = allSavings.find(s => s.battery.id === selected?.id) ?? null

  const scheduled = selected
    ? scheduleSlots(targetSlots, selected.kwh, selected.charge_rate_kw, selected.efficiency, heatmap?.cells, selected.output_kw)
    : []

  const winStart = targetSlots.length ? new Date(targetSlots[0].valid_from).getTime() : 0
  const winEnd = targetSlots.length ? new Date(targetSlots[targetSlots.length - 1].valid_to).getTime() : 0
  const cosyTarget = selected && cosySlotsRaw.length
    ? expandToHalfHours(sliceToDay(cosySlotsRaw, winStart, winEnd))
    : []
  const cosyScheduled = selected && cosyTarget.length
    ? scheduleSlots(cosyTarget, selected.kwh, selected.charge_rate_kw, selected.efficiency, heatmap?.cells, selected.output_kw)
    : []

  return (
    <div className="bg-slate-800 rounded-xl p-5 border border-slate-700">
      {/* Header */}
      <div className="flex items-start justify-between mb-4 flex-wrap gap-2">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-sm font-medium text-slate-400 uppercase tracking-wide">Battery Optimiser</h2>
            {hasBacktest && backtestDays && (
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300">
                {backtestDays}-DAY BACKTEST
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            {usingTomorrow ? "Tomorrow's schedule" : "Today's remaining prices"}
            {' · '}{targetSlots.length} slots{catalog ? ` · prices verified ${catalog.prices_verified}` : ''}
          </p>
        </div>
      </div>

      {/* Product selector */}
      {batteries.length > 0 && (() => {
        const renderBtn = (b: BatteryProduct) => (
          <button
            key={b.id}
            type="button"
            onClick={() => setSelectedId(b.id)}
            className={`px-3 py-2 rounded-lg text-xs font-medium transition-colors text-left cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-400 ${
              selectedId === b.id
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
            }`}
          >
            <div className="flex items-center gap-1.5">
              <span>{b.name}</span>
              {b.id === bestWholeHomeId && (
                <span className="text-[9px] px-1 py-0.5 rounded bg-green-500/20 text-green-300 font-semibold">
                  BEST ROI
                </span>
              )}
            </div>
            <div className={`font-normal ${selectedId === b.id ? 'text-indigo-200' : 'text-slate-400'}`}>
              {b.kwh} kWh · {b.output_kw} kW · {b.plug_in ? '13A plug' : 'installed'}
            </div>
          </button>
        )
        const wholeHome = batteries.filter(b => b.whole_home)
        const portable = batteries.filter(b => !b.whole_home)
        return (
          <div className="mb-5 space-y-3">
            {wholeHome.length > 0 && (
              <div>
                <p className="text-xs font-medium text-slate-400 uppercase tracking-wide mb-2">Whole-home (installed)</p>
                <div className="flex gap-2 flex-wrap">{wholeHome.map(renderBtn)}</div>
              </div>
            )}
            {portable.length > 0 && (
              <div>
                <p className="text-xs font-medium text-slate-500 uppercase tracking-wide mb-2">
                  Portable · not for whole-home bill reduction
                </p>
                <div className="flex gap-2 flex-wrap opacity-80">{portable.map(renderBtn)}</div>
              </div>
            )}
          </div>
        )
      })()}

      {/* Selected battery detail */}
      {selected && (
        <div className="mb-5 p-3 bg-slate-900/50 rounded-lg border border-slate-700/50 flex flex-wrap gap-4 items-start justify-between">
          <div>
            <p className="text-sm font-semibold text-slate-200">{selected.name}</p>
            <p className="text-xs text-slate-400 mt-0.5">{selected.notes}</p>
            <a href={selected.url} target="_blank" rel="noopener noreferrer"
              className="text-xs text-indigo-400 hover:text-indigo-300 mt-1 inline-block">
              View product →
            </a>
          </div>
          <div className="flex gap-6 text-right flex-wrap">
            <div>
              <p className="text-xs text-slate-500">Battery</p>
              <p className="text-base font-bold text-slate-200 tabular-nums">{penceToPounds(selected.price_gbp * 100)}</p>
            </div>
            {selected.install_gbp > 0 && (
              <div>
                <p className="text-xs text-slate-500">+ Installation</p>
                <p className="text-base font-bold text-slate-400 tabular-nums">~{penceToPounds(selected.install_gbp * 100)}</p>
              </div>
            )}
            <div>
              <p className="text-xs text-slate-500">Output</p>
              <p className={`text-base font-bold tabular-nums ${outputVerdict && !outputVerdict.sufficient ? 'text-amber-400' : 'text-slate-200'}`}>
                {selected.output_kw} kW
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Total</p>
              <p className="text-base font-bold text-slate-100 tabular-nums">{penceToPounds((selected.price_gbp + selected.install_gbp) * 100)}</p>
            </div>
          </div>
        </div>
      )}

      {/* Discharge-power warning */}
      {outputVerdict && !outputVerdict.sufficient && outputVerdict.message && (
        <div className="mb-5 px-3 py-2 bg-amber-900/20 border border-amber-800/40 rounded-lg text-xs text-amber-400">
          ⚠ {outputVerdict.message}
        </div>
      )}

      {/* Savings stats */}
      {selectedRow && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
          <div className="bg-slate-900/50 rounded-lg p-3">
            <p className="text-xs text-slate-500 mb-1">Avg charge price</p>
            <p className="text-lg font-bold text-green-400 tabular-nums">{selectedRow.repSavings.avgChargePence.toFixed(1)}p</p>
            <p className="text-xs text-slate-500">{selectedRow.repSavings.chargeSlotCount} slots (today/tmrw)</p>
          </div>
          <div className="bg-slate-900/50 rounded-lg p-3">
            <p className="text-xs text-slate-500 mb-1">Avg avoided rate</p>
            <p className="text-lg font-bold text-red-400 tabular-nums">{selectedRow.repSavings.avgDischargePence.toFixed(1)}p</p>
            <p className="text-xs text-slate-500">during discharge</p>
          </div>
          <div className="bg-slate-900/50 rounded-lg p-3">
            <p className="text-xs text-slate-500 mb-1">
              {selectedRow.backtestDays ? `Avg daily (${selectedRow.backtestDays}d)` : 'Est. daily saving'}
            </p>
            <p className="text-lg font-bold text-indigo-400 tabular-nums">{penceToPounds(selectedRow.dailyPence)}</p>
            {selectedRow.repSavings.isConsumptionLimited ? (
              <>
                <p className="text-xs text-amber-500">{selectedRow.effectiveKwh.toFixed(1)} kWh/day shifted</p>
                {!selectedRow.backtestDays && (
                  <p className="text-xs text-slate-500">max {penceToPounds(selectedRow.repSavings.theoreticalDailyPence)}</p>
                )}
              </>
            ) : (
              <p className="text-xs text-slate-500">{selectedRow.effectiveKwh.toFixed(1)} kWh/day shifted</p>
            )}
          </div>
          <div className="bg-slate-900/50 rounded-lg p-3">
            <p className="text-xs text-slate-500 mb-1">
              {selectedRow.backtestDays ? 'Backtested / mo' : 'Est. monthly saving'}
            </p>
            <p className="text-lg font-bold text-indigo-300 tabular-nums">{penceToPounds(selectedRow.monthlyPence)}</p>
            {selectedRow.paybackYears !== null && (
              <p className="text-xs text-slate-500">
                payback {selectedRow.paybackYears.toFixed(1)} yrs
              </p>
            )}
          </div>
        </div>
      )}

      {selectedRow && selectedRow.repSavings.isConsumptionLimited && (
        <div className="mb-4 px-3 py-2 bg-amber-900/20 border border-amber-800/40 rounded-lg text-xs text-amber-400">
          Saving capped at ~{selectedRow.effectiveKwh.toFixed(1)} kWh/day by typical peak consumption (less than this battery&apos;s capacity).
          A smaller battery may offer faster payback — shiftable appliances are always cheaper run directly during cheap slots than cycled through a battery.
        </div>
      )}

      {/* Per-tariff schedule */}
      <p className="text-xs text-slate-500 mb-2">Price timeline (charge / discharge windows — hover or tap a bar)</p>
      <ScheduleView title="Agile" scheduled={scheduled} />
      {cosyScheduled.length > 0 && <ScheduleView title="Octopus Cosy" scheduled={cosyScheduled} />}

      {/* Comparison table */}
      {batteries.length > 0 && (
        <div>
          <p className="text-xs font-medium text-slate-400 uppercase tracking-wide mb-3">
            All battery options compared {hasBacktest && backtestDays ? `(${backtestDays}-day actual usage backtest)` : ''}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-slate-500 border-b border-slate-700">
                  <th className="text-left pb-2 font-medium">Model</th>
                  <th className="text-right pb-2 font-medium">kWh</th>
                  <th className="text-right pb-2 font-medium">Price</th>
                  <th className="text-right pb-2 font-medium">+Install</th>
                  <th className="text-right pb-2 font-medium">Agile/mo</th>
                  <th className="text-right pb-2 font-medium">Payback</th>
                  <th className="text-right pb-2 font-medium">Cosy/mo</th>
                  <th className="text-right pb-2 font-medium">Payback (Cosy)</th>
                  <th className="text-right pb-2 font-medium">Type</th>
                </tr>
              </thead>
              <tbody>
                {(() => {
                  const renderRow = (row: (typeof allSavings)[number]) => {
                    const { battery: b, repSavings, monthlyPence, cosyMonthlyPence, paybackYears, cosyPaybackYears } = row
                    const isSelected = b.id === selectedId
                    return (
                      <tr
                        key={b.id}
                        tabIndex={0}
                        onClick={() => setSelectedId(b.id)}
                        onKeyDown={e => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            setSelectedId(b.id)
                          }
                        }}
                        className={`border-b border-slate-700/50 cursor-pointer transition-colors focus:outline-none focus:bg-slate-700/40 ${
                          isSelected ? 'text-slate-100 bg-slate-700/20' : 'text-slate-400 hover:text-slate-300'
                        }`}
                      >
                        <td className="py-2 pr-4">
                          <span className={`font-medium ${isSelected ? 'text-indigo-400' : ''}`}>{b.name}</span>
                          {repSavings.isConsumptionLimited && <span className="ml-1 text-amber-500">†</span>}
                        </td>
                        <td className="text-right py-2 tabular-nums">{b.kwh}</td>
                        <td className="text-right py-2 tabular-nums">{penceToPounds(b.price_gbp * 100)}</td>
                        <td className="text-right py-2 tabular-nums">{b.install_gbp ? `~${penceToPounds(b.install_gbp * 100)}` : '—'}</td>
                        <td className="text-right py-2 text-indigo-400 font-semibold tabular-nums">{penceToPounds(monthlyPence)}</td>
                        <td className="text-right py-2 tabular-nums">{paybackYears !== null ? `${paybackYears.toFixed(1)} yrs` : '—'}</td>
                        <td className="text-right py-2 text-purple-400 tabular-nums">
                          {cosyMonthlyPence !== null ? penceToPounds(cosyMonthlyPence) : '—'}
                        </td>
                        <td className="text-right py-2 text-slate-500 tabular-nums">
                          {cosyPaybackYears !== null ? `${cosyPaybackYears.toFixed(1)} yrs` : '—'}
                        </td>
                        <td className="text-right py-2">{b.plug_in ? '🔌 plug-in' : '🔧 installed'}</td>
                      </tr>
                    )
                  }
                  const groupHeader = (label: string) => (
                    <tr key={label}>
                      <td colSpan={9} className="pt-3 pb-1 text-[11px] uppercase tracking-wide text-slate-500 font-semibold">
                        {label}
                      </td>
                    </tr>
                  )
                  const wholeHome = allSavings.filter(x => x.battery.whole_home)
                  const portable = allSavings.filter(x => !x.battery.whole_home)
                  return (
                    <>
                      {wholeHome.length > 0 && groupHeader('Whole-home (installed)')}
                      {wholeHome.map(renderRow)}
                      {portable.length > 0 && groupHeader('Portable · not for whole-home bill reduction')}
                      {portable.map(renderRow)}
                    </>
                  )
                })()}
              </tbody>
            </table>
            <p className="text-xs text-slate-600 mt-2">
              † saving capped at your typical peak-hour consumption (less than battery capacity) · click row to select.
              {hasBacktest && backtestDays
                ? ` Monthly savings & payback averaged across ${backtestDays} complete days of actual meter data and historical Agile/Cosy prices.`
                : ' Agile & Cosy savings modelled over one representative full day so they stay comparable.'}
            </p>
          </div>
        </div>
      )}

      <p className="text-xs text-slate-600 mt-4">
        Charges during cheapest slots; discharges at all slots above break-even (avg charge ÷ {Math.round((selected?.efficiency ?? ROUND_TRIP_EFFICIENCY) * 100)}% AC round-trip efficiency) in time order — multi-cycle if cheap midday slots allow recharging.
        Prices verified {catalog?.prices_verified ?? 'at build time'} — update <code>BATTERY_CATALOG</code> in <code>scripts/fetch_data.py</code> when they change.
      </p>
    </div>
  )
}
