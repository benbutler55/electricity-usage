import { useState } from 'react'
import {
  ComposedChart, Line, XAxis, YAxis, Tooltip, ReferenceLine,
  ReferenceArea, ResponsiveContainer, CartesianGrid,
} from 'recharts'
import { usePrices } from '../../hooks/usePrices'
import { useNow } from '../../hooks/useNow'
import { LoadingSpinner } from '../shared/LoadingSpinner'
import { ErrorBanner } from '../shared/ErrorBanner'
import {
  formatTime,
  formatDate,
  formatDateTime,
  localDateString,
  londonDayBoundsMs,
  londonMidnightMsForDate,
} from '../../lib/formatters'
import { getPriceTier, tierBgClass, tierTextClass } from '../../lib/priceColour'
import { cheapestUpcomingBlocks } from '../../lib/agileZones'

interface ChartPoint {
  ts: number
  price: number
}

interface CustomTooltipProps {
  active?: boolean
  payload?: Array<{ payload: ChartPoint }>
}

function AgileTooltip({ active, payload }: CustomTooltipProps) {
  if (!active || !payload?.length) return null
  const pt = payload[0].payload
  const tier = getPriceTier(pt.price)
  return (
    <div className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs shadow-lg">
      <div className="text-slate-400 mb-1">{formatDateTime(pt.ts)}</div>
      <div className="flex items-center gap-2">
        <span className={`font-bold text-sm tabular-nums ${tierTextClass(pt.price)}`}>
          {pt.price.toFixed(2)}p/kWh
        </span>
        <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium text-white ${tierBgClass(pt.price)}`}>
          {tier}
        </span>
      </div>
    </div>
  )
}

export function AgileLineChart() {
  const { data, loading, error } = usePrices()
  const now = useNow(60_000)
  const [range, setRange] = useState<'upcoming' | 'full'>('upcoming')

  if (loading) return <LoadingSpinner heightClass="h-80" />
  if (error || !data) return <ErrorBanner />

  const nowMs = now.getTime()
  const todayStr = localDateString(now)
  const { startMs: todayStartMs } = londonDayBoundsMs(now, 0)

  const allPoints: ChartPoint[] = data.slots
    .map(s => ({
      ts: new Date(s.valid_from).getTime(),
      price: s.value_inc_vat,
    }))
    .sort((a, b) => a.ts - b.ts)

  const upcomingPoints = allPoints.filter(p => p.ts >= todayStartMs)
  const points = range === 'upcoming' && upcomingPoints.length > 0 ? upcomingPoints : allPoints

  if (points.length === 0) return <ErrorBanner message="No Agile price slots available" />

  const minTs = points[0].ts
  const maxTs = points[points.length - 1].ts
  const prices = points.map(p => p.price)
  const yMin = Math.min(0, Math.floor(Math.min(...prices) - 2))
  const yMax = Math.max(35, Math.ceil(Math.max(...prices) + 3))

  // Midnight day-divider lines within [minTs, maxTs]
  const seenDays = [...new Set(points.map(p => localDateString(new Date(p.ts))))].sort()
  const midnights = seenDays
    .map(d => ({ date: d, ts: londonMidnightMsForDate(d) }))
    .filter(m => m.ts > minTs && m.ts < maxTs)

  const bestBlocks = cheapestUpcomingBlocks(data.slots, nowMs, [1, 2, 3])

  return (
    <div className="bg-slate-800 rounded-xl p-5 border border-slate-700 flex flex-col">
      <div className="flex items-start justify-between mb-3 gap-2 flex-wrap">
        <div>
          <h2 className="text-sm font-medium text-slate-400 uppercase tracking-wide">
            Agile Prices
          </h2>
          {!data.tomorrow_available && (
            <p className="text-xs text-slate-500 mt-0.5">Tomorrow&apos;s prices publish 4–8pm</p>
          )}
        </div>
        <div className="flex items-center gap-1 bg-slate-900/70 p-0.5 rounded-lg border border-slate-700/70 text-xs">
          <button
            type="button"
            onClick={() => setRange('upcoming')}
            className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
              range === 'upcoming' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Today &amp; Tomorrow
          </button>
          <button
            type="button"
            onClick={() => setRange('full')}
            className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
              range === 'full' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            72h + Forecast
          </button>
        </div>
      </div>

      <div className="flex items-center gap-3 text-xs text-slate-500 mb-3 flex-wrap">
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-blue-500" /> negative</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-green-500" /> &lt;16p</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-500" /> 16–30p</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-500" /> 30p+</span>
      </div>

      <ResponsiveContainer width="100%" height={260}>
        <ComposedChart data={points} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#334155" />

          <ReferenceArea y1={yMin} y2={0} fill="#3b82f6" fillOpacity={0.08} ifOverflow="hidden" />
          <ReferenceArea y1={0} y2={16} fill="#22c55e" fillOpacity={0.06} ifOverflow="hidden" />
          <ReferenceArea y1={16} y2={30} fill="#f59e0b" fillOpacity={0.06} ifOverflow="hidden" />
          <ReferenceArea y1={30} y2={yMax} fill="#ef4444" fillOpacity={0.06} ifOverflow="hidden" />

          <ReferenceLine y={0} stroke="#475569" strokeDasharray="2 2" />

          {midnights.map(m => (
            <ReferenceLine
              key={m.date}
              x={m.ts}
              stroke="#475569"
              strokeDasharray="3 3"
              label={{
                value: m.date === todayStr ? 'Today' : formatDate(m.ts).split(' ')[0],
                fill: '#64748b',
                fontSize: 10,
                position: 'insideTopLeft',
              }}
            />
          ))}

          {nowMs >= minTs && nowMs <= maxTs && (
            <ReferenceLine
              x={nowMs}
              stroke="#e2e8f0"
              strokeDasharray="4 2"
              label={{ value: 'now', fill: '#e2e8f0', fontSize: 10, position: 'insideTopRight' }}
            />
          )}

          <XAxis
            dataKey="ts"
            type="number"
            scale="time"
            domain={[minTs, maxTs]}
            tick={{ fill: '#94a3b8', fontSize: 10 }}
            tickLine={false}
            axisLine={{ stroke: '#334155' }}
            tickCount={range === 'upcoming' ? 7 : 6}
            tickFormatter={(v: number) =>
              range === 'upcoming' ? formatTime(v) : `${formatDate(v).split(' ')[0]} ${formatTime(v)}`
            }
          />
          <YAxis
            domain={[yMin, yMax]}
            tick={{ fill: '#94a3b8', fontSize: 10 }}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v: number) => `${v}p`}
            width={38}
          />
          <Tooltip content={<AgileTooltip />} />
          <Line
            type="stepAfter"
            dataKey="price"
            dot={false}
            stroke="#818cf8"
            strokeWidth={2}
            activeDot={{ r: 4, fill: '#818cf8' }}
          />
        </ComposedChart>
      </ResponsiveContainer>

      {bestBlocks.length > 0 && (
        <div className="mt-3 pt-3 border-t border-slate-700/70">
          <p className="text-[11px] uppercase tracking-wide text-slate-500 mb-2">
            Cheapest upcoming appliance windows
          </p>
          <div className="grid grid-cols-3 gap-2">
            {bestBlocks.map(b => {
              const isTomorrow = localDateString(b.valid_from) !== todayStr
              return (
                <div key={b.hours} className="bg-slate-900/50 rounded-lg px-2.5 py-1.5 border border-slate-700/50">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span className="font-semibold text-slate-300">{b.hours}h</span>
                    <span className={`font-bold tabular-nums ${tierTextClass(b.avgPrice)}`}>
                      {b.avgPrice.toFixed(1)}p
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 tabular-nums mt-0.5 truncate">
                    {isTomorrow ? 'Tmrw ' : ''}{formatTime(b.valid_from)}–{formatTime(b.valid_to)}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
