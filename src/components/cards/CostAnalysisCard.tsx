import { useData } from '../../hooks/useData'
import type { HeatmapData } from '../../types/data'
import { StatTile } from '../shared/StatTile'
import { LoadingSpinner } from '../shared/LoadingSpinner'
import { ErrorBanner } from '../shared/ErrorBanner'
import { penceToPounds, formatPrice, formatKwh } from '../../lib/formatters'
import { tierTextClass } from '../../lib/priceColour'
import { calcCostAnalysisMetrics } from '../../lib/agileZones'

const HOURS = ['12am','1am','2am','3am','4am','5am','6am','7am','8am','9am','10am','11am',
               '12pm','1pm','2pm','3pm','4pm','5pm','6pm','7pm','8pm','9pm','10pm','11pm']

export function CostAnalysisCard() {
  const { data: heatmap, loading, error } = useData<HeatmapData>('./data/heatmap.json')

  if (loading) return <LoadingSpinner />
  if (error || !heatmap) return <ErrorBanner />

  const metrics = calcCostAnalysisMetrics(heatmap.cells)
  if (!metrics) return <ErrorBanner message="Not enough data yet — check back once consumption history is available" />

  const { cheapestHour, peakHour, peakPct, dailyPeakKwh, dailyShiftSavingPence } = metrics

  return (
    <div className="bg-slate-800 rounded-xl p-5 border border-slate-700">
      <h2 className="text-sm font-medium text-slate-400 uppercase tracking-wide mb-4">Cost Analysis</h2>
      <div className="grid grid-cols-2 gap-4 mb-4">
        <div className="flex flex-col gap-1">
          <span className="text-xs text-slate-400 uppercase tracking-wide">Cheapest hour</span>
          <span className={`text-xl font-bold ${tierTextClass(cheapestHour.avgPrice)}`}>
            {HOURS[cheapestHour.hour]}
          </span>
          <span className="text-xs text-slate-500">avg {formatPrice(cheapestHour.avgPrice)}/kWh</span>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs text-slate-400 uppercase tracking-wide">Most expensive hour</span>
          <span className={`text-xl font-bold ${tierTextClass(peakHour.avgPrice)}`}>
            {HOURS[peakHour.hour]}
          </span>
          <span className="text-xs text-slate-500">avg {formatPrice(peakHour.avgPrice)}/kWh</span>
        </div>
        <StatTile
          label="Usage in peak (4–7pm)"
          value={`${peakPct.toFixed(0)}%`}
          sub={`~${formatKwh(dailyPeakKwh)}/day`}
        />
        {dailyShiftSavingPence > 0 && (
          <div className="flex flex-col gap-1">
            <span className="text-xs text-slate-400 uppercase tracking-wide">Potential daily saving</span>
            <span className="text-xl font-bold text-green-400">{penceToPounds(dailyShiftSavingPence)}</span>
            <span className="text-xs text-slate-500">shifting 4–7pm to {HOURS[cheapestHour.hour]}</span>
          </div>
        )}
      </div>
      <p className="text-xs text-slate-500">Based on {heatmap.basis_days} days of data</p>
    </div>
  )
}
