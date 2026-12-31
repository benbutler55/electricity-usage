import { useState } from 'react'
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
  CartesianGrid, Cell, ReferenceLine,
} from 'recharts'
import { useDaily } from '../../hooks/useDaily'
import { LoadingSpinner } from '../shared/LoadingSpinner'
import { ErrorBanner } from '../shared/ErrorBanner'
import { penceToPounds, formatKwh, localDateString } from '../../lib/formatters'

interface DayPoint {
  label: string
  date: string
  cost: number
  kwh: number
  avgRate: number | null
  slotCount: number
  complete: boolean
  isToday: boolean
}

interface CustomTooltipProps {
  active?: boolean
  payload?: Array<{ payload: DayPoint }>
}

function DailyTooltip({ active, payload }: CustomTooltipProps) {
  if (!active || !payload?.length) return null
  const pt = payload[0].payload
  return (
    <div className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs shadow-lg space-y-1">
      <div className="text-slate-300 font-semibold">
        {pt.label} {!pt.complete && <span className="text-amber-400 font-normal">({pt.slotCount} slots)</span>}
      </div>
      <div className="flex justify-between gap-4">
        <span className="text-slate-400">Unit cost</span>
        <span className="font-semibold text-indigo-300 tabular-nums">{penceToPounds(pt.cost)}</span>
      </div>
      <div className="flex justify-between gap-4">
        <span className="text-slate-400">Usage</span>
        <span className="font-semibold text-slate-200 tabular-nums">{formatKwh(pt.kwh)}</span>
      </div>
      {pt.avgRate !== null && (
        <div className="flex justify-between gap-4 border-t border-slate-800 pt-1">
          <span className="text-slate-400">Avg rate</span>
          <span className="text-slate-300 tabular-nums">{pt.avgRate.toFixed(1)}p/kWh</span>
        </div>
      )}
    </div>
  )
}

export function DailyCostBarChart() {
  const { data, loading, error } = useDaily()
  const [metric, setMetric] = useState<'cost' | 'kwh'>('cost')

  if (loading) return <LoadingSpinner heightClass="h-80" />
  if (error || !data) return <ErrorBanner />
  if (data.days.length === 0) return <ErrorBanner message="No daily cost history yet" />

  const today = localDateString(new Date())

  const points: DayPoint[] = data.days.map(d => ({
    label: new Date(d.date + 'T12:00:00Z').toLocaleDateString('en-GB', {
      weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/London',
    }),
    date: d.date,
    cost: d.cost_pence,
    kwh: d.kwh,
    avgRate: d.kwh > 0 ? d.cost_pence / d.kwh : null,
    slotCount: d.slot_count,
    complete: d.complete,
    isToday: d.date === today,
  }))

  const completePoints = points.filter(p => p.complete)
  const avgBasis = completePoints.length > 0 ? completePoints : points
  const avgCost = avgBasis.reduce((a, p) => a + p.cost, 0) / avgBasis.length
  const avgKwh = avgBasis.reduce((a, p) => a + p.kwh, 0) / avgBasis.length
  const activeAvg = metric === 'cost' ? avgCost : avgKwh

  return (
    <div className="bg-slate-800 rounded-xl p-5 border border-slate-700">
      <div className="flex items-start justify-between mb-4 gap-2 flex-wrap">
        <div>
          <h2 className="text-sm font-medium text-slate-400 uppercase tracking-wide">
            Daily {metric === 'cost' ? 'Unit Cost' : 'Usage'} (30 days)
          </h2>
          <span className="text-xs text-slate-500">
            avg {metric === 'cost' ? `${penceToPounds(avgCost)}/day` : `${formatKwh(avgKwh)}/day`} (complete days)
          </span>
        </div>

        <div className="flex items-center gap-1 bg-slate-900/70 p-0.5 rounded-lg border border-slate-700/70 text-xs">
          <button
            type="button"
            onClick={() => setMetric('cost')}
            className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
              metric === 'cost' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Cost (£)
          </button>
          <button
            type="button"
            onClick={() => setMetric('kwh')}
            className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
              metric === 'kwh' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Usage (kWh)
          </button>
        </div>
      </div>

      <ResponsiveContainer width="100%" height={270}>
        <BarChart data={points} margin={{ top: 8, right: 8, left: 0, bottom: 32 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#334155" vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fill: '#94a3b8', fontSize: 9 }}
            tickLine={false}
            angle={-45}
            textAnchor="end"
            interval={3}
            axisLine={{ stroke: '#334155' }}
          />
          <YAxis
            tick={{ fill: '#94a3b8', fontSize: 10 }}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v: number) => (metric === 'cost' ? penceToPounds(v) : `${v.toFixed(0)}kWh`)}
            width={48}
          />
          <ReferenceLine y={activeAvg} stroke="#6366f1" strokeDasharray="4 2" strokeWidth={1} />
          <Tooltip content={<DailyTooltip />} />
          <Bar dataKey={metric} radius={[3, 3, 0, 0]} maxBarSize={24}>
            {points.map((p, i) => (
              <Cell
                key={i}
                fill={p.isToday ? '#6366f1' : p.complete ? '#475569' : '#334155'}
                fillOpacity={p.isToday ? 1 : 0.85}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      <p className="text-xs text-slate-500 mt-1">
        Purple = today · darker bars = incomplete day · dashed line = 30-day average · unit cost excl. standing charge
      </p>
    </div>
  )
}
