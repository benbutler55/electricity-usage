import { useState } from 'react'
import { useData } from '../../hooks/useData'
import type { HeatmapData, HeatmapCell } from '../../types/data'
import { LoadingSpinner } from '../shared/LoadingSpinner'
import { ErrorBanner } from '../shared/ErrorBanner'
import { formatPrice } from '../../lib/formatters'

type HeatmapMetric = 'price' | 'usage' | 'spend'

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const HOUR_LABELS = Array.from({ length: 24 }, (_, i) => {
  if (i === 0) return '12am'
  if (i < 12) return `${i}am`
  if (i === 12) return '12pm'
  return `${i - 12}pm`
})

function interpolateColour(t: number): string {
  const clamped = Math.max(0, Math.min(1, t))
  // 0 = green (#22c55e), 0.5 = amber (#f59e0b), 1 = red (#ef4444)
  const r = clamped < 0.5
    ? Math.round(34 + (245 - 34) * (clamped * 2))
    : Math.round(245 + (239 - 245) * ((clamped - 0.5) * 2))
  const g = clamped < 0.5
    ? Math.round(197 + (158 - 197) * (clamped * 2))
    : Math.round(158 + (68 - 158) * ((clamped - 0.5) * 2))
  const b = clamped < 0.5
    ? Math.round(94 + (11 - 94) * (clamped * 2))
    : Math.round(11 + (68 - 11) * ((clamped - 0.5) * 2))
  return `rgb(${r},${g},${b})`
}

function cellValue(cell: HeatmapCell, metric: HeatmapMetric): number {
  if (metric === 'price') return cell.avg_price_inc_vat
  // Heatmap cells average 30-min slots; ×2 converts to intuitive hourly rate (kWh/hr & p/hr)
  if (metric === 'usage') return cell.avg_kwh * 2
  return cell.avg_cost_pence * 2
}

function formatMetricValue(val: number, metric: HeatmapMetric): string {
  if (metric === 'price') return formatPrice(val)
  if (metric === 'usage') return `${val.toFixed(2)} kWh/h`
  return `${val.toFixed(1)}p/h`
}

export function HeatmapGrid() {
  const { data, loading, error } = useData<HeatmapData>('./data/heatmap.json')
  const [metric, setMetric] = useState<HeatmapMetric>('price')
  const [tooltip, setTooltip] = useState<{ cell: HeatmapCell; x: number; y: number } | null>(null)
  const [pinnedCell, setPinnedCell] = useState<HeatmapCell | null>(null)

  if (loading) return <LoadingSpinner heightClass="h-96" />
  if (error || !data) return <ErrorBanner />

  const cellMap: Record<number, Record<number, HeatmapCell>> = {}
  for (const cell of data.cells) {
    if (!cellMap[cell.hour]) cellMap[cell.hour] = {}
    cellMap[cell.hour][cell.day_of_week] = cell
  }

  if (data.cells.length === 0) {
    return <ErrorBanner message="No heatmap data yet — prices will appear once consumption history is matched" />
  }

  const allVals = data.cells.map(c => cellValue(c, metric))
  const minV = Math.min(...allVals)
  const maxV = Math.max(...allVals)
  const range = maxV - minV || 1

  const clampedTooltipPos = (x: number, y: number) => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1024
    const left = x + 190 > vw ? Math.max(8, x - 188) : x + 12
    const top = Math.max(8, y - 56)
    return { left, top }
  }

  const titleByMetric: Record<HeatmapMetric, string> = {
    price: 'Avg Price by Time of Day',
    usage: 'Avg Usage by Time of Day',
    spend: 'Avg Spend by Time of Day',
  }

  return (
    <div className="bg-slate-800 rounded-xl p-5 border border-slate-700">
      <div className="flex items-start justify-between mb-4 gap-3 flex-wrap">
        <div>
          <h2 className="text-sm font-medium text-slate-400 uppercase tracking-wide">
            {titleByMetric[metric]}
          </h2>
          <div className="flex items-center gap-2 text-xs text-slate-500 mt-1">
            <span className="text-green-400 tabular-nums">{formatMetricValue(minV, metric)}</span>
            <div
              className="w-16 h-2 rounded"
              style={{ background: 'linear-gradient(to right, #22c55e, #f59e0b, #ef4444)' }}
            />
            <span className="text-red-400 tabular-nums">{formatMetricValue(maxV, metric)}</span>
          </div>
        </div>

        <div className="flex items-center gap-1 bg-slate-900/70 p-0.5 rounded-lg border border-slate-700/70 text-xs">
          {([
            ['price', 'Price (p/kWh)'],
            ['usage', 'Usage (kWh/h)'],
            ['spend', 'Spend (p/h)'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setMetric(key)}
              className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                metric === key ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto">
        <div style={{ minWidth: 340 }}>
          {/* Day headers */}
          <div className="flex mb-1 ml-10">
            {DAYS.map(d => (
              <div key={d} className="flex-1 text-center text-xs text-slate-400">{d}</div>
            ))}
          </div>

          {/* Grid rows */}
          {HOUR_LABELS.map((label, hour) => (
            <div key={hour} className="flex items-center mb-0.5">
              <div className="w-10 text-right pr-2 text-xs text-slate-500 shrink-0">{label}</div>
              {DAYS.map((dayName, dow) => {
                const cell = cellMap[hour]?.[dow]
                const val = cell ? cellValue(cell, metric) : null
                const t = val !== null ? (val - minV) / range : 0.5
                const colour = cell ? interpolateColour(t) : '#1e293b'
                const isPinned = pinnedCell?.hour === hour && pinnedCell?.day_of_week === dow
                return (
                  <button
                    key={dow}
                    type="button"
                    disabled={!cell}
                    aria-label={
                      cell
                        ? `${dayName} ${label}: ${formatPrice(cell.avg_price_inc_vat)}/kWh, ${(cell.avg_kwh * 2).toFixed(2)} kWh/h, ${(cell.avg_cost_pence * 2).toFixed(1)}p/h`
                        : `${dayName} ${label}: no data`
                    }
                    className={`flex-1 h-5 mx-0.5 rounded-sm relative focus:outline-none focus:ring-2 focus:ring-indigo-400 ${
                      cell ? 'cursor-pointer' : 'cursor-default'
                    } ${isPinned ? 'ring-2 ring-white' : ''}`}
                    style={{ backgroundColor: colour, opacity: cell ? 1 : 0.2 }}
                    onMouseEnter={e => cell && setTooltip({ cell, x: e.clientX, y: e.clientY })}
                    onMouseMove={e => cell && setTooltip(prev => (prev ? { ...prev, x: e.clientX, y: e.clientY } : null))}
                    onMouseLeave={() => setTooltip(null)}
                    onClick={() => cell && setPinnedCell(prev => (prev === cell ? null : cell))}
                  />
                )
              })}
            </div>
          ))}
        </div>
      </div>

      {/* Pinned detail strip for touch / keyboard users */}
      {pinnedCell && (
        <div className="mt-3 px-3 py-2 bg-slate-900/70 border border-slate-700 rounded-lg flex items-center justify-between flex-wrap gap-2 text-xs">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-slate-200 font-semibold">
              {DAYS[pinnedCell.day_of_week]} {HOUR_LABELS[pinnedCell.hour]}
            </span>
            <span className="text-slate-300 tabular-nums">
              {formatPrice(pinnedCell.avg_price_inc_vat)}/kWh
            </span>
            <span className="text-slate-300 tabular-nums">
              {(pinnedCell.avg_kwh * 2).toFixed(2)} kWh/h
            </span>
            <span className="text-indigo-300 tabular-nums">
              {(pinnedCell.avg_cost_pence * 2).toFixed(1)}p/h
            </span>
            <span className="text-slate-500">({pinnedCell.sample_count} slots)</span>
          </div>
          <button
            type="button"
            onClick={() => setPinnedCell(null)}
            className="text-slate-500 hover:text-slate-300 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Clamped floating tooltip for desktop hover */}
      {tooltip && (() => {
        const pos = clampedTooltipPos(tooltip.x, tooltip.y)
        return (
          <div
            className="fixed z-50 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs pointer-events-none shadow-lg w-44"
            style={{ left: pos.left, top: pos.top }}
          >
            <div className="text-slate-200 font-semibold mb-1">
              {DAYS[tooltip.cell.day_of_week]} {HOUR_LABELS[tooltip.cell.hour]}
            </div>
            <div className="flex justify-between text-slate-400">
              <span>Price</span>
              <span className="text-slate-200 tabular-nums">{formatPrice(tooltip.cell.avg_price_inc_vat)}/kWh</span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>Usage</span>
              <span className="text-slate-200 tabular-nums">{(tooltip.cell.avg_kwh * 2).toFixed(2)} kWh/h</span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>Spend</span>
              <span className="text-indigo-300 tabular-nums">{(tooltip.cell.avg_cost_pence * 2).toFixed(1)}p/h</span>
            </div>
            <div className="text-slate-500 mt-1">{tooltip.cell.sample_count} slots</div>
          </div>
        )
      })()}

      <p className="text-xs text-slate-500 mt-2">
        Based on {data.basis_days} days — hover or tap a cell for details
      </p>
    </div>
  )
}
