import { useData } from '../../hooks/useData'
import type { MonthlyData } from '../../types/data'
import { StatTile } from '../shared/StatTile'
import { LoadingSpinner } from '../shared/LoadingSpinner'
import { ErrorBanner } from '../shared/ErrorBanner'
import { penceToPounds, formatKwh, formatMonthLabel } from '../../lib/formatters'

export function MonthlySummaryCard() {
  const { data, loading, error } = useData<MonthlyData>('./data/monthly.json')

  if (loading) return <LoadingSpinner />
  if (error || !data) return <ErrorBanner />

  const { current, previous } = data
  const hasPrevious = previous.days_complete > 0 || previous.cost_pence > 0
  const projectedDelta = current.projected_cost_pence - previous.projected_cost_pence
  const dailyDelta = current.avg_daily_cost_pence - previous.avg_daily_cost_pence
  const deltaSign = projectedDelta >= 0 ? '+' : ''
  const deltaClass = projectedDelta > 0 ? 'text-red-400' : 'text-green-400'

  return (
    <div className="bg-slate-800 rounded-xl p-5 border border-slate-700">
      <h2 className="text-sm font-medium text-slate-400 uppercase tracking-wide mb-1">
        {formatMonthLabel(current.month)}
      </h2>
      <p className="text-xs text-slate-500 mb-4">
        {current.days_complete} of {current.days_in_month} days complete
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
        <StatTile
          label="Spent so far"
          value={penceToPounds(current.cost_pence)}
          sub={`incl. ${data.standing_charge_per_day.toFixed(1)}p/day SC`}
        />
        <StatTile
          label="Projected total"
          value={penceToPounds(current.projected_cost_pence)}
          sub={`avg ${penceToPounds(current.avg_daily_cost_pence)}/day incl. SC`}
        />
        <StatTile
          label="Total usage"
          value={formatKwh(current.kwh)}
        />
      </div>

      {hasPrevious && (
        <div className="border-t border-slate-700 pt-3 flex items-center gap-3 flex-wrap">
          <span className="text-xs text-slate-500">
            Projected vs {formatMonthLabel(previous.month)} ({penceToPounds(previous.projected_cost_pence)}):
          </span>
          <span className={`text-sm font-semibold tabular-nums ${deltaClass}`}>
            {deltaSign}{penceToPounds(projectedDelta)}
          </span>
          <span className="text-xs text-slate-500">
            (daily avg {penceToPounds(previous.avg_daily_cost_pence)}/day · {dailyDelta >= 0 ? '+' : ''}{penceToPounds(dailyDelta)}/day)
          </span>
        </div>
      )}
    </div>
  )
}
