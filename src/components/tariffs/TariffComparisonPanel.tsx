import { useData } from '../../hooks/useData'
import { usePrices } from '../../hooks/usePrices'
import { useNow } from '../../hooks/useNow'
import type { TariffComparisonData, TariffEntry, PriceSlot } from '../../types/data'
import { tierColour } from '../../lib/priceColour'
import { londonDayBoundsMs, penceToPounds } from '../../lib/formatters'
import { LoadingSpinner } from '../shared/LoadingSpinner'

interface Band {
  leftPct: number
  widthPct: number
  price: number
}

function slotsToBands(slots: PriceSlot[], referenceDate: Date): Band[] {
  const { startMs: midnight, endMs: end } = londonDayBoundsMs(referenceDate, 0)
  const span = Math.max(1, end - midnight)
  return slots
    .map(s => ({ from: +new Date(s.valid_from), to: +new Date(s.valid_to), price: s.value_inc_vat }))
    .filter(s => s.to > midnight && s.from < end)
    .sort((a, b) => a.from - b.from)
    .map(s => ({
      leftPct: ((Math.max(s.from, midnight) - midnight) / span) * 100,
      widthPct: ((Math.min(s.to, end) - Math.max(s.from, midnight)) / span) * 100,
      price: s.price,
    }))
}

const TIME_LABELS = ['00:00', '06:00', '12:00', '18:00', '23:30']

function BandBar({ bands }: { bands: Band[] }) {
  return (
    <>
      <div className="relative h-8 rounded overflow-hidden bg-slate-900/50">
        {bands.map((b, i) => (
          <div
            key={i}
            className="absolute top-0 bottom-0 flex items-center justify-center"
            style={{ left: `${b.leftPct}%`, width: `${b.widthPct}%`, backgroundColor: tierColour(b.price), opacity: 0.85 }}
            title={`${b.price.toFixed(1)}p/kWh`}
          >
            {b.widthPct > 12 && (
              <span className="text-white font-semibold" style={{ fontSize: '9px' }}>
                {b.price.toFixed(1)}p
              </span>
            )}
          </div>
        ))}
      </div>
      <div className="flex justify-between mt-1 text-slate-600" style={{ fontSize: '9px' }}>
        {TIME_LABELS.map(t => <span key={t}>{t}</span>)}
      </div>
    </>
  )
}

const BADGE: Record<string, { label: string; hex: string; eligibility?: string }> = {
  go:       { label: 'FIXED',    hex: '#22c55e', eligibility: 'Requires EV' },
  cosy:     { label: 'FIXED',    hex: '#f59e0b', eligibility: 'Heat pump / electric heat' },
  flux:     { label: 'DYNAMIC',  hex: '#a855f7', eligibility: 'Requires battery + export' },
  flexible: { label: 'VARIABLE', hex: '#94a3b8', eligibility: 'Standard flat rate' },
}

function TariffCard({
  tariff,
  now,
  isCheapest,
}: {
  tariff: TariffEntry
  now: Date
  isCheapest: boolean
}) {
  const { label, hex, eligibility } = BADGE[tariff.id] ?? { label: 'FIXED', hex: '#64748b' }
  const bands = slotsToBands(tariff.slots, now)
  const rates = [...new Set(bands.map(b => b.price))].sort((a, b) => a - b)
  const est = tariff.est_30d_cost_pence
  const delta = tariff.delta_vs_agile_pence

  return (
    <div
      className={`bg-slate-900/50 rounded-lg p-3.5 border ${
        isCheapest ? 'border-green-500/40' : 'border-slate-700/50'
      }`}
    >
      <div className="flex justify-between items-start mb-2 gap-2">
        <div>
          <div className="flex items-center gap-2">
            <p className="text-sm font-semibold text-slate-200">{tariff.name}</p>
            {isCheapest && (
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-green-500/20 text-green-400">
                CHEAPEST 30D
              </span>
            )}
          </div>
          {eligibility && <p className="text-[11px] text-slate-500">{eligibility}</p>}
        </div>
        <span
          className="text-xs font-semibold px-1.5 py-0.5 rounded shrink-0"
          style={{ color: hex, backgroundColor: hex + '20' }}
        >
          {label}
        </span>
      </div>

      <BandBar bands={bands} />

      <div className="flex items-center justify-between gap-2 mt-2.5 flex-wrap text-xs">
        <span className="text-slate-500">
          {rates.length > 0 ? rates.map(r => `${r.toFixed(1)}p`).join(' · ') : 'No today rates'}
          {tariff.standing_charge_per_day != null && (
            <span> · {tariff.standing_charge_per_day.toFixed(1)}p SC</span>
          )}
        </span>

        {est != null && (
          <span className="flex items-center gap-1.5 tabular-nums">
            <span className="text-slate-300 font-semibold">30d: {penceToPounds(est)}</span>
            {delta != null && (
              <span className={delta < 0 ? 'text-green-400 font-medium' : 'text-red-400 font-medium'}>
                ({delta >= 0 ? '+' : ''}{penceToPounds(delta)})
              </span>
            )}
          </span>
        )}
      </div>
    </div>
  )
}

export function TariffComparisonPanel() {
  const { data: tariffData, loading: tl } = useData<TariffComparisonData>('./data/tariff_comparison.json')
  const { data: prices, loading: pl } = usePrices()
  const now = useNow(60_000)

  if (tl && pl) return <LoadingSpinner heightClass="h-64" />
  if (!tariffData && !prices) return null

  const agileBands: Band[] = prices ? slotsToBands(prices.slots, now) : []
  const displayOrder = ['cosy', 'flexible', 'go', 'flux']
  const displayTariffs = [...(tariffData?.tariffs ?? [])].sort(
    (a, b) => displayOrder.indexOf(a.id) - displayOrder.indexOf(b.id)
  )

  // Determine cheapest 30-day tariff across Agile + comparison tariffs
  const candidates: Array<{ id: string; cost: number }> = []
  if (tariffData?.agile_30d_cost_pence != null) {
    candidates.push({ id: 'agile', cost: tariffData.agile_30d_cost_pence })
  }
  for (const t of displayTariffs) {
    if (t.est_30d_cost_pence != null) {
      candidates.push({ id: t.id, cost: t.est_30d_cost_pence })
    }
  }
  const cheapestId = candidates.length > 0
    ? candidates.reduce((a, b) => (a.cost < b.cost ? a : b)).id
    : null

  return (
    <div className="bg-slate-800 rounded-xl p-5 border border-slate-700">
      <div className="flex items-start justify-between mb-4 flex-wrap gap-2">
        <div>
          <h2 className="text-sm font-medium text-slate-400 uppercase tracking-wide">Tariff Comparison</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Today&apos;s rate structure &amp; 30-day bill replay on your actual usage · Region {tariffData?.region ?? '—'}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div
          className={`bg-slate-900/50 rounded-lg p-3.5 border ${
            cheapestId === 'agile' ? 'border-green-500/40' : 'border-indigo-500/30'
          }`}
        >
          <div className="flex justify-between items-start mb-2 gap-2">
            <div>
              <div className="flex items-center gap-2">
                <p className="text-sm font-semibold text-slate-200">Agile Octopus</p>
                {cheapestId === 'agile' && (
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-green-500/20 text-green-400">
                    CHEAPEST 30D
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500">Your current tariff</p>
            </div>
            <span
              className="text-xs font-semibold px-1.5 py-0.5 rounded shrink-0"
              style={{ color: '#818cf8', backgroundColor: '#6366f120' }}
            >
              LIVE
            </span>
          </div>

          {agileBands.length > 0 ? (
            <>
              <BandBar bands={agileBands} />
              <div className="flex items-center justify-between gap-2 mt-2.5 flex-wrap text-xs">
                <span className="text-slate-500">
                  {Math.min(...agileBands.map(b => b.price)).toFixed(1)}p –{' '}
                  {Math.max(...agileBands.map(b => b.price)).toFixed(1)}p today
                  {tariffData?.agile_standing_charge_per_day != null && (
                    <span> · {tariffData.agile_standing_charge_per_day.toFixed(1)}p SC</span>
                  )}
                </span>
                {tariffData?.agile_30d_cost_pence != null && (
                  <span className="text-indigo-300 font-semibold tabular-nums">
                    30d: {penceToPounds(tariffData.agile_30d_cost_pence)}
                  </span>
                )}
              </div>
            </>
          ) : (
            <p className="text-xs text-slate-600 mt-2">Loading…</p>
          )}
        </div>

        {displayTariffs.map(t => (
          <TariffCard key={t.id} tariff={t} now={now} isCheapest={cheapestId === t.id} />
        ))}
      </div>

      {tariffData?.agile_30d_cost_pence != null && (
        <p className="text-xs text-slate-500 mt-3">
          30d estimates replay your actual half-hourly meter usage against each tariff&apos;s historical rates + standing charge (without behavioural load-shifting).
        </p>
      )}
    </div>
  )
}
