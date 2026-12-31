import {
  ComposedChart, Bar, Line, XAxis, YAxis, Tooltip, ReferenceLine,
  ResponsiveContainer, CartesianGrid, Cell,
} from 'recharts'
import { usePrices } from '../../hooks/usePrices'
import { useConsumption } from '../../hooks/useConsumption'
import { useNow } from '../../hooks/useNow'
import { LoadingSpinner } from '../shared/LoadingSpinner'
import { ErrorBanner } from '../shared/ErrorBanner'
import {
  formatTime,
  formatDate,
  formatDateTime,
  localDateString,
  londonMidnightMsForDate,
} from '../../lib/formatters'
import { tierColour, tierTextClass } from '../../lib/priceColour'

interface ChartPoint {
  ts: number
  kwh: number | null
  price: number
  cost: number | null
  barColour: string
}

interface CustomTooltipProps {
  active?: boolean
  payload?: Array<{ payload: ChartPoint }>
}

function OverlayTooltip({ active, payload }: CustomTooltipProps) {
  if (!active || !payload?.length) return null
  const pt = payload[0].payload
  return (
    <div className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs shadow-lg space-y-1">
      <div className="text-slate-400">{formatDateTime(pt.ts)}</div>
      <div className="flex justify-between gap-4">
        <span className="text-slate-400">Price</span>
        <span className={`font-semibold tabular-nums ${tierTextClass(pt.price)}`}>
          {pt.price.toFixed(2)}p/kWh
        </span>
      </div>
      <div className="flex justify-between gap-4">
        <span className="text-slate-400">Usage</span>
        <span className="font-semibold text-slate-200 tabular-nums">
          {pt.kwh !== null ? `${pt.kwh.toFixed(3)} kWh` : 'Pending meter data'}
        </span>
      </div>
      {pt.cost !== null && (
        <div className="flex justify-between gap-4 border-t border-slate-800 pt-1">
          <span className="text-slate-400">Slot cost</span>
          <span className="font-semibold text-indigo-300 tabular-nums">{pt.cost.toFixed(2)}p</span>
        </div>
      )}
    </div>
  )
}

export function ConsumptionOverlay() {
  const { data: consumption, loading: cl, error: ce } = useConsumption()
  const { data: prices, loading: pl, error: pe } = usePrices()
  const now = useNow(60_000)

  if (cl || pl) return <LoadingSpinner heightClass="h-80" />
  if ((ce && pe) || !prices) return <ErrorBanner />

  const nowMs = now.getTime()
  const cutoffMs = nowMs - 72 * 60 * 60 * 1000
  const priceSlots = prices.slots
    .filter(s => {
      const t = new Date(s.valid_from).getTime()
      return t >= cutoffMs && t <= nowMs
    })
    .sort((a, b) => new Date(a.valid_from).getTime() - new Date(b.valid_from).getTime())

  const consumptionMap = new Map(
    consumption?.slots.map(s => [new Date(s.interval_start).toISOString(), s.consumption]) ?? []
  )

  const points: ChartPoint[] = priceSlots.map(s => {
    const utcKey = new Date(s.valid_from).toISOString()
    const kwh = consumptionMap.get(utcKey) ?? null
    const price = s.value_inc_vat
    return {
      ts: new Date(s.valid_from).getTime(),
      kwh,
      price,
      cost: kwh !== null ? kwh * price : null,
      barColour: tierColour(price),
    }
  })

  if (points.length === 0) return <ErrorBanner message="No 72h consumption/price overlap yet" />

  const minTs = points[0].ts
  const maxTs = points[points.length - 1].ts
  const seenDays = [...new Set(points.map(p => localDateString(new Date(p.ts))))].sort()
  const midnights = seenDays
    .map(d => ({ date: d, ts: londonMidnightMsForDate(d) }))
    .filter(m => m.ts > minTs && m.ts < maxTs)

  const consumedSlots = points.filter(p => p.kwh !== null).length
  const totalSlots = points.length
  const lagNote = consumedSlots < totalSlots
    ? `${consumedSlots}/${totalSlots} slots have data · meter lags ~24–48h`
    : undefined

  return (
    <div className="bg-slate-800 rounded-xl p-5 border border-slate-700 flex flex-col">
      <div className="flex items-start justify-between mb-4 gap-2 flex-wrap">
        <div>
          <h2 className="text-sm font-medium text-slate-400 uppercase tracking-wide">
            Consumption vs Price (72h)
          </h2>
          {lagNote && <p className="text-xs text-slate-500 mt-0.5">{lagNote}</p>}
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-500">
          <span className="flex items-center gap-1"><span className="w-5 h-0.5 bg-indigo-400" /> price</span>
          <span className="flex items-center gap-1"><span className="w-3.5 h-3 bg-slate-500 rounded-sm" /> kWh (tier-coloured)</span>
        </div>
      </div>

      <ResponsiveContainer width="100%" height={280}>
        <ComposedChart data={points} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
          {midnights.map(m => (
            <ReferenceLine
              key={m.date}
              x={m.ts}
              stroke="#475569"
              strokeDasharray="3 3"
              label={{
                value: formatDate(m.ts).split(' ')[0],
                fill: '#64748b',
                fontSize: 10,
                position: 'insideTopLeft',
              }}
            />
          ))}
          <XAxis
            dataKey="ts"
            type="number"
            scale="time"
            domain={[minTs, maxTs]}
            tick={{ fill: '#94a3b8', fontSize: 10 }}
            tickLine={false}
            tickCount={6}
            tickFormatter={(v: number) => `${formatDate(v).split(' ')[0]} ${formatTime(v)}`}
            axisLine={{ stroke: '#334155' }}
          />
          <YAxis
            yAxisId="kwh"
            tick={{ fill: '#94a3b8', fontSize: 10 }}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v: number) => `${v}kWh`}
            width={46}
          />
          <YAxis
            yAxisId="price"
            orientation="right"
            tick={{ fill: '#94a3b8', fontSize: 10 }}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v: number) => `${v}p`}
            width={34}
          />
          <Tooltip content={<OverlayTooltip />} />
          <Bar yAxisId="kwh" dataKey="kwh" maxBarSize={14} radius={[2, 2, 0, 0]}>
            {points.map((p, i) => (
              <Cell key={i} fill={p.barColour} fillOpacity={p.kwh !== null ? 0.75 : 0} />
            ))}
          </Bar>
          <Line
            yAxisId="price"
            type="stepAfter"
            dataKey="price"
            dot={false}
            stroke="#818cf8"
            strokeWidth={1.5}
            connectNulls
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}
