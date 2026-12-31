import { useState } from 'react'
import { usePrices } from '../../hooks/usePrices'
import { useData } from '../../hooks/useData'
import type { HeatmapData, BatteryCatalog, BatteryProduct, TariffComparisonData } from '../../types/data'
import { LoadingSpinner } from '../shared/LoadingSpinner'
import { ErrorBanner } from '../shared/ErrorBanner'
import { formatTime, penceToPounds, londonDayBoundsMs } from '../../lib/formatters'
import { tierColour } from '../../lib/priceColour'
import { scheduleSlots, comparisonSavings, representativeComparisonDay, sliceToDay, expandToHalfHours, peakDemandKw, assessOutputPower, ROUND_TRIP_EFFICIENCY } from '../../lib/agileZones'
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
 * Rendered once per tariff (Agile, Cosy) so both look identical — the schedule is
 * already normalised to half-hour slots upstream, so this stays tariff-agnostic.
 */
function ScheduleView({ title, scheduled }: { title: string; scheduled: ScheduledSlot[] }) {
  const chargeGroups = groupConsecutive(scheduled, 'charge')
  const dischargeGroups = groupConsecutive(scheduled, 'discharge')

  const prices = scheduled.map(s => s.slot.value_inc_vat)
  const minP = prices.length ? Math.min(...prices) : 0
  const maxP = prices.length ? Math.max(...prices) : 1
  const priceRange = maxP - minP || 1

  return (
    <div className="mb-6">
      <p className="text-xs font-semibold text-slate-300 uppercase tracking-wide mb-2">{title}</p>

      {/* Price timeline */}
      <div className="mb-4">
        <div className="flex gap-0.5 h-16 items-end">
          {scheduled.map(({ slot, action }, i) => {
            const heightPct = 20 + ((slot.value_inc_vat - minP) / priceRange) * 80
            const colour = action !== 'normal' ? ACTION_COLOUR[action] : tierColour(slot.value_inc_vat)
            return (
              <div key={i} className="flex-1 rounded-sm cursor-default"
                style={{ height: `${heightPct}%`, backgroundColor: colour, opacity: action === 'normal' ? 0.4 : 0.9 }}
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

      <div className="flex gap-4 mb-5 text-xs text-slate-400">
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
                <span className="text-sm text-slate-300">{formatTime(g.from)} – {formatTime(g.to)}</span>
                <span className="text-sm font-semibold text-green-400">{g.avgPrice.toFixed(1)}p/kWh</span>
              </div>
            ))}
        </div>
        <div>
          <p className="text-xs font-medium text-red-400 uppercase tracking-wide mb-2">Avoid grid (discharge)</p>
          {dischargeGroups.length === 0
            ? <p className="text-xs text-slate-500">No data</p>
            : dischargeGroups.map((g, i) => (
              <div key={i} className="flex justify-between items-center py-1.5 border-b border-slate-700/50">
                <span className="text-sm text-slate-300">{formatTime(g.from)} – {formatTime(g.to)}</span>
                <span className="text-sm font-semibold text-red-400">{g.avgPrice.toFixed(1)}p/kWh</span>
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
  const [selectedId, setSelectedId] = useState('givenergy-all-in-one')

  if (loading) return <LoadingSpinner />
  if (error || !prices) return <ErrorBanner />

  const now = new Date()
  const tomorrowStartMs = londonDayBoundsMs(now, 1).startMs

  const tomorrowSlots = prices.slots.filter(s => new Date(s.valid_from).getTime() >= tomorrowStartMs)
  const todayRemaining = prices.slots.filter(s => new Date(s.valid_from) >= now)
  const targetSlots = tomorrowSlots.length >= 24 ? tomorrowSlots : todayRemaining
  const usingTomorrow = tomorrowSlots.length >= 24

  const batteries: BatteryProduct[] = catalog?.batteries ?? []
  const selected = batteries.find(b => b.id === selectedId) ?? batteries[0]

  // Can the selected battery's continuous discharge power cover this home's
  // busiest expensive-rate hour (the load it would actually discharge into)?
  // If not, the saving above is optimistic — the shortfall is still imported
  // at the peak rate.
  const peakKw = peakDemandKw(heatmap?.cells)
  const outputVerdict = selected ? assessOutputPower(selected.output_kw, peakKw) : null

  // Compared against Agile: Octopus Cosy — eligible for electric-boiler / storage-heater
  // homes (unlike Octopus Go, which needs an EV/smart charger). The purpose-built
  // storage-heater tariff (Snug Octopus) has no public API product code and is currently
  // unavailable, so Cosy is the closest live comparator for this home.
  const cosySlotsRaw = tariffComparison?.tariffs.find(t => t.id === 'cosy')?.slots ?? []

  // Savings are scored over one stable, fully-covered day so the comparison is
  // apples-to-apples across tariffs and never collapses to £0.00 on a partial
  // day (e.g. before tomorrow's Agile prices publish).  comparisonSavings slices
  // each tariff to this shared window (clipping Cosy's multi-hour rate periods).
  const cmpWindow = representativeComparisonDay(prices.slots)

  // Compute savings for all batteries (for comparison table)
  const allSavings = batteries.map(b => ({
    battery: b,
    savings: comparisonSavings(prices.slots, cmpWindow, b.kwh, heatmap?.cells, b.charge_rate_kw, b.efficiency, b.output_kw),
    cosySavings: cosySlotsRaw.length > 0
      ? comparisonSavings(cosySlotsRaw, cmpWindow, b.kwh, heatmap?.cells, b.charge_rate_kw, b.efficiency, b.output_kw)
      : null,
  }))

  const selectedSavings = allSavings.find(s => s.battery.id === selectedId)?.savings
    ?? comparisonSavings(prices.slots, cmpWindow, selected?.kwh ?? 5, heatmap?.cells, selected?.charge_rate_kw, selected?.efficiency, selected?.output_kw)

  const scheduled = selected
    ? scheduleSlots(targetSlots, selected.kwh, selected.charge_rate_kw, selected.efficiency, heatmap?.cells, selected.output_kw)
    : []

  // Cosy schedule, over the SAME window as Agile so the two timelines line up.
  // Cosy's coarse multi-hour rate periods are clipped to the window then expanded
  // onto a 30-min grid, so it flows through scheduleSlots exactly like Agile.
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
          <h2 className="text-sm font-medium text-slate-400 uppercase tracking-wide">Battery Optimiser</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {usingTomorrow ? "Tomorrow's schedule" : "Today's remaining prices"}
            {' · '}{targetSlots.length} slots · {catalog ? `prices verified ${catalog.prices_verified}` : ''}
          </p>
        </div>
      </div>

      {/* Product selector — grouped: whole-home options first, portable kept for comparison */}
      {batteries.length > 0 && (() => {
        const renderBtn = (b: BatteryProduct) => (
          <button
            key={b.id}
            onClick={() => setSelectedId(b.id)}
            className={`px-3 py-2 rounded-lg text-xs font-medium transition-colors text-left ${
              selectedId === b.id
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
            }`}
          >
            <div>{b.name}</div>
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
              <p className="text-base font-bold text-slate-200">{penceToPounds(selected.price_gbp * 100)}</p>
            </div>
            {selected.install_gbp > 0 && (
              <div>
                <p className="text-xs text-slate-500">+ Installation</p>
                <p className="text-base font-bold text-slate-400">~{penceToPounds(selected.install_gbp * 100)}</p>
              </div>
            )}
            <div>
              <p className="text-xs text-slate-500">Output</p>
              <p className={`text-base font-bold ${outputVerdict && !outputVerdict.sufficient ? 'text-amber-400' : 'text-slate-200'}`}>
                {selected.output_kw} kW
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Total</p>
              <p className="text-base font-bold text-slate-100">{penceToPounds((selected.price_gbp + selected.install_gbp) * 100)}</p>
            </div>
          </div>
        </div>
      )}

      {/* Discharge-power warning: battery can't cover the home's peak load */}
      {outputVerdict && !outputVerdict.sufficient && outputVerdict.message && (
        <div className="mb-5 px-3 py-2 bg-amber-900/20 border border-amber-800/40 rounded-lg text-xs text-amber-400">
          ⚠ {outputVerdict.message}
        </div>
      )}

      {/* Savings stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
        <div className="bg-slate-900/50 rounded-lg p-3">
          <p className="text-xs text-slate-500 mb-1">Avg charge price</p>
          <p className="text-lg font-bold text-green-400">{selectedSavings.avgChargePence.toFixed(1)}p</p>
          <p className="text-xs text-slate-500">{selectedSavings.chargeSlotCount} slots</p>
        </div>
        <div className="bg-slate-900/50 rounded-lg p-3">
          <p className="text-xs text-slate-500 mb-1">Avg avoided rate</p>
          <p className="text-lg font-bold text-red-400">{selectedSavings.avgDischargePence.toFixed(1)}p</p>
          <p className="text-xs text-slate-500">during discharge</p>
        </div>
        <div className="bg-slate-900/50 rounded-lg p-3">
          <p className="text-xs text-slate-500 mb-1">Est. daily saving</p>
          <p className="text-lg font-bold text-indigo-400">{penceToPounds(selectedSavings.dailyPence)}</p>
          {selectedSavings.isConsumptionLimited ? (
            <>
              <p className="text-xs text-amber-500">{selectedSavings.effectiveKwh.toFixed(1)} kWh shifted</p>
              <p className="text-xs text-slate-500">max {penceToPounds(selectedSavings.theoreticalDailyPence)}</p>
            </>
          ) : (
            <p className="text-xs text-slate-500">{selectedSavings.effectiveKwh.toFixed(1)} kWh shifted</p>
          )}
        </div>
        <div className="bg-slate-900/50 rounded-lg p-3">
          <p className="text-xs text-slate-500 mb-1">Est. monthly saving</p>
          <p className="text-lg font-bold text-indigo-300">{penceToPounds(selectedSavings.monthlyPence)}</p>
          {selectedSavings.isConsumptionLimited && (
            <p className="text-xs text-slate-500">max {penceToPounds(selectedSavings.theoreticalDailyPence * 30)}</p>
          )}
          {selected && selectedSavings.monthlyPence > 0 && (
            <p className="text-xs text-slate-500">
              payback {((selected.price_gbp + selected.install_gbp) / (selectedSavings.monthlyPence / 100) / 12).toFixed(1)} yrs
            </p>
          )}
        </div>
      </div>

      {selectedSavings.isConsumptionLimited && (
        <div className="mb-4 px-3 py-2 bg-amber-900/20 border border-amber-800/40 rounded-lg text-xs text-amber-400">
          Saving capped at ~{selectedSavings.effectiveKwh.toFixed(1)} kWh/day by typical peak consumption (less than this battery&apos;s capacity).
          A smaller battery may offer faster payback — shiftable appliances are always cheaper run directly during cheap slots than cycled through a battery.
        </div>
      )}

      {/* Per-tariff schedule: timeline + charge/discharge windows */}
      <p className="text-xs text-slate-500 mb-2">Price timeline (charge / discharge windows)</p>
      <ScheduleView title="Agile" scheduled={scheduled} />
      {cosyScheduled.length > 0 && <ScheduleView title="Octopus Cosy" scheduled={cosyScheduled} />}

      {/* Comparison table */}
      {batteries.length > 0 && (
        <div>
          <p className="text-xs font-medium text-slate-400 uppercase tracking-wide mb-3">All battery options compared</p>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-slate-500 border-b border-slate-700">
                  <th className="text-left pb-2 font-medium">Model</th>
                  <th className="text-right pb-2 font-medium">kWh</th>
                  <th className="text-right pb-2 font-medium">Price</th>
                  <th className="text-right pb-2 font-medium">+Install</th>
                  <th className="text-right pb-2 font-medium">Monthly saving</th>
                  <th className="text-right pb-2 font-medium">Payback</th>
                  <th className="text-right pb-2 font-medium">Cosy/mo</th>
                  <th className="text-right pb-2 font-medium">Payback (Cosy)</th>
                  <th className="text-right pb-2 font-medium">Type</th>
                </tr>
              </thead>
              <tbody>
                {(() => {
                  const renderRow = (row: (typeof allSavings)[number]) => {
                    const { battery: b, savings: s, cosySavings: gs } = row
                    const total = b.price_gbp + b.install_gbp
                    const monthlyGbp = s.monthlyPence / 100
                    const paybackYears = monthlyGbp > 0 ? (total / monthlyGbp / 12).toFixed(1) : '—'
                    const cosyMonthlyGbp = gs ? gs.monthlyPence / 100 : null
                    const cosyPaybackYears = cosyMonthlyGbp && cosyMonthlyGbp > 0
                      ? (total / cosyMonthlyGbp / 12).toFixed(1)
                      : null
                    const isSelected = b.id === selectedId
                    return (
                      <tr
                        key={b.id}
                        onClick={() => setSelectedId(b.id)}
                        className={`border-b border-slate-700/50 cursor-pointer transition-colors ${
                          isSelected ? 'text-slate-100' : 'text-slate-400 hover:text-slate-300'
                        }`}
                      >
                        <td className="py-2 pr-4">
                          <span className={`font-medium ${isSelected ? 'text-indigo-400' : ''}`}>{b.name}</span>
                          {s.isConsumptionLimited && <span className="ml-1 text-amber-500">†</span>}
                        </td>
                        <td className="text-right py-2">{b.kwh}</td>
                        <td className="text-right py-2">{penceToPounds(b.price_gbp * 100)}</td>
                        <td className="text-right py-2">{b.install_gbp ? `~${penceToPounds(b.install_gbp * 100)}` : '—'}</td>
                        <td className="text-right py-2 text-indigo-400 font-semibold">{penceToPounds(s.monthlyPence)}</td>
                        <td className="text-right py-2">{paybackYears} yrs</td>
                        <td className="text-right py-2 text-purple-400">
                          {gs ? penceToPounds(gs.monthlyPence) : '—'}
                        </td>
                        <td className="text-right py-2 text-slate-500">
                          {cosyPaybackYears ? `${cosyPaybackYears} yrs` : '—'}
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
              Agile &amp; Cosy savings modelled over one representative full day so they stay comparable.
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
