export interface PriceSlot {
  valid_from: string   // ISO8601Z
  valid_to: string
  value_exc_vat: number  // p/kWh
  value_inc_vat: number  // p/kWh, may be negative
}

export interface PricesData {
  fetched_at: string
  tomorrow_available: boolean
  slots: PriceSlot[]
}

export interface ConsumptionSlot {
  interval_start: string  // ISO8601Z
  interval_end: string
  consumption: number     // kWh
}

export interface ConsumptionData {
  fetched_at: string
  period_from: string
  period_to: string
  slots: ConsumptionSlot[]
}

export interface DayRecord {
  date: string       // YYYY-MM-DD in Europe/London
  cost_pence: number
  kwh: number
  slot_count: number
  complete: boolean
}

export interface DailyData {
  fetched_at: string
  days: DayRecord[]
}

export interface MonthSummary {
  month: string               // YYYY-MM
  cost_pence: number
  kwh: number
  days_complete: number
  days_in_month: number
  projected_cost_pence: number
  avg_daily_cost_pence: number
}

export interface MonthlyData {
  fetched_at: string
  standing_charge_per_day: number  // p/day inc VAT
  current: MonthSummary
  previous: MonthSummary
}

export interface HeatmapCell {
  hour: number         // 0-23
  day_of_week: number  // 0=Monday, 6=Sunday
  avg_price_inc_vat: number  // p/kWh
  avg_cost_pence: number     // avg pence per 30-min slot
  avg_kwh: number            // avg kWh per 30-min slot
  sample_count: number
}

export interface HeatmapData {
  fetched_at: string
  basis_days: number
  cells: HeatmapCell[]
}

export interface BatteryBacktest {
  basis_days: number
  agile_avg_daily_pence: number
  agile_monthly_pence: number
  agile_avg_kwh: number
  cosy_avg_daily_pence?: number | null
  cosy_monthly_pence?: number | null
}

export interface BatteryProduct {
  id: string
  name: string
  kwh: number
  charge_rate_kw: number
  output_kw: number      // continuous discharge power — caps how much load the battery can cover at once
  efficiency: number
  price_gbp: number
  install_gbp: number
  plug_in: boolean
  whole_home: boolean
  url: string
  notes: string
  backtest_30d?: BatteryBacktest | null
}

export interface BatteryCatalog {
  generated_at: string
  prices_verified: string
  batteries: BatteryProduct[]
}

export interface MetaData {
  fetched_at: string
  mpan: string
  meter_serial: string
  tariff_code: string    // e.g. E-1R-AGILE-24-10-01-C
  product_slug: string   // e.g. AGILE-24-10-01
  region: string         // single letter, e.g. C
}

export interface TariffEntry {
  id: string           // 'go' | 'cosy' | 'flux' | 'flexible'
  name: string
  product_slug: string
  slots: PriceSlot[]   // recent 72h + tomorrow slots for visual band rendering
  standing_charge_per_day?: number | null
  est_30d_cost_pence?: number | null
  est_30d_unit_pence?: number | null
  delta_vs_agile_pence?: number | null
  matched_slots?: number
}

export interface TariffComparisonData {
  fetched_at: string
  region: string
  basis_days?: number
  agile_30d_cost_pence?: number | null
  agile_standing_charge_per_day?: number | null
  tariffs: TariffEntry[]
}
