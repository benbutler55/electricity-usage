# Electricity Usage Dashboard

Personal electricity usage dashboard for Octopus Energy (Agile tariff), deployed to GitHub Pages.

## Features

- **Live status bar** — auto-ticking current & next Agile price badges with countdown, dynamic browser tab title (`⚡ 14.2p · Electricity`), stale-data indicator if a scheduled fetch was skipped, and in-place data refresh (shared fetch cache across cards)
- **Live Agile prices & appliance window finder** — half-hourly prices colour-coded by tier (negative / `<16p` / `16–30p` / `30p+`) with a `Today & Tomorrow` / `72h + Forecast` range switcher, London midnight day dividers, exact `"now"` marker, and cheapest upcoming contiguous **1h / 2h / 3h** appliance windows
- **Today summary** — unit cost, consumption, and average rate paid for the latest available day; falls back to the most recent complete day when today's meter data hasn't arrived yet
- **Consumption vs price overlay** — 72-hour dual-axis chart overlaying tier-coloured kWh bars with the price line, midnight dividers, and per-slot cost tooltips; consumption bars populate as meter data arrives (~24–48h lag)
- **Tariff comparison with 30-day bill replay** — compares Agile against dynamically discovered Octopus Cosy, Flexible, Go, and Intelligent Flux tariffs with today's time-of-day rate bands and an apples-to-apples **30-day bill replay** over your actual half-hourly meter readings (including standing charges)
- **30-day daily cost / usage chart** — toggle between unit cost (£) and usage (kWh) with a 30-day complete-day average reference line and rich tooltips (cost, kWh, avg p/kWh)
- **Time-of-day heatmap** — 24h × 7-day interactive grid with a **Price (p/kWh) / Usage (kWh/h) / Spend (p/h)** metric switcher, clamped tooltips, and tap/keyboard detail pinning
- **Cost analysis** — cheapest/dearest hours, peak usage percentage & daily kWh (4–7pm), and 30-day estimated daily saving from shifting peak load
- **Battery optimiser with 30-day backtest** — selectable battery products grouped into **whole-home (installed)** and **portable** (kept for comparison but flagged as unsuitable for whole-home bill reduction). Shows interactive Agile and Octopus Cosy charge/discharge schedules side by side, a **discharge-power check** against your busiest expensive-rate hour (`avg_kwh × 2` kW), and **30-day backtested** monthly savings & payback averaged across actual historical meter usage and Agile/Cosy prices (falling back to a representative full day when backtest data is unavailable)
- **Monthly summary** — current month spend & projected full-month total (with DST-aware complete-day detection and prorated standing charge) compared against the complete previous calendar month

## Architecture

```
GitHub Actions (every 2h + push to main)
  → keepalive job (scheduled runs only; actions: write)
  → build job (contents: read)
      → Python fetches Octopus Energy API
          - Account discovery (active property, import MPAN, active meter serial, tariff, region)
          - Agile prices: 72h history + today + tomorrow → prices.json
          - Consumption: last 72h → consumption.json
          - Historical consumption & Agile prices (back to 1st of previous month):
              - Last 30d daily totals → daily.json
              - Last 30d heatmap (24h × 7d avg price, kWh & cost per 30-min slot) → heatmap.json
              - Current & complete previous calendar month summaries → monthly.json
          - Dynamic tariff discovery + 30d rate replay (Go, Cosy, Flux, Flexible) → tariff_comparison.json
          - Battery catalogue + 30d actual-usage Agile/Cosy backtest → batteries.json
          - Account metadata → meta.json
      → Vite builds React app (JSON included via public/ passthrough)
      → Uploads GitHub Pages artifact
  → deploy job (needs: build; pages: write + id-token: write)
      → Deploys artifact to GitHub Pages (with automatic indexing-delay retry)
```

Data files are generated at build time and never committed to git.

## Data files

| File | Contents | Updated |
|---|---|---|
| `prices.json` | Half-hourly Agile prices, 72h back + tomorrow | Every 2h |
| `consumption.json` | Half-hourly meter readings, last 72h | Every 2h |
| `daily.json` | Daily unit cost + kWh totals, last 30 days (DST-aware `complete`) | Every 2h |
| `heatmap.json` | Avg price, cost & kWh per 30-min slot by hour × day-of-week | Every 2h |
| `monthly.json` | Current and complete previous calendar month summaries (incl. standing charge) | Every 2h |
| `tariff_comparison.json` | 72h+tomorrow rate bands + 30-day bill replay for Go, Cosy, Flux & Flexible | Every 2h |
| `batteries.json` | Battery catalogue specs + 30-day Agile/Cosy backtest results | Every 2h |
| `meta.json` | MPAN, meter serial, tariff code, fetch timestamp | Every 2h |

## Setup

### 1. Create GitHub repository

Create a public repo named `electricity-usage` on your GitHub account.

### 2. Get your Octopus API key

Log in at [octopus.energy](https://octopus.energy) → Account → Developer settings → Generate API key.

### 3. Add GitHub Secrets

In the repo: Settings → Secrets and variables → Actions → New repository secret:

| Secret | Value |
|---|---|
| `OCTOPUS_API_KEY` | Your API key (starts with `sk_`) |
| `OCTOPUS_ACCOUNT_NUMBER` | Your account number (format: `A-XXXXXXXX`) |

MPAN, meter serial, tariff code, and region are auto-discovered from your active property's import meter point.
If your account has multiple meters (e.g. after a smart meter upgrade), the script probes each serial and uses the one that returns consumption data.

### 4. Enable GitHub Pages

Settings → Pages → Source: **GitHub Actions**

### 5. Push and deploy

```bash
git remote add origin git@github.com:YOUR_USERNAME/electricity-usage.git
git push -u origin main
```

The workflow triggers automatically on push and every 2 hours thereafter.
Your dashboard will be live at `https://YOUR_USERNAME.github.io/electricity-usage/`

## Local development

### Python data fetch (requires your API key)

```bash
pip install -r scripts/requirements.txt
OCTOPUS_API_KEY=sk_... OCTOPUS_ACCOUNT_NUMBER=A-... python scripts/fetch_data.py
```

### React dev server

```bash
npm install
npm run dev
# http://localhost:5173
```

Data files from the Python fetch are served by the Vite dev server from `public/data/`.

### Tests & linting

```bash
npm run lint                # ESLint
npx tsc --noEmit -p tsconfig.app.json
npm test                    # Vitest — battery savings, cost analysis, timezone & formatter tests
npm run build               # Full TypeScript + Vite production build
ruff check scripts/         # Python linting
python -m pytest scripts/   # Octopus client + fetch_data unit tests
```

## Notes

- **Split Pages deploy**: `fetch-and-deploy.yml` runs `build` and `deploy` as separate jobs with `concurrency.cancel-in-progress: false` and a 10s retry fallback on `actions/deploy-pages@v5`, preventing the intermittent GitHub Actions artifact-indexing race condition (`No artifacts named "github-pages" were found`).
- **Keepalive**: on scheduled runs the workflow calls the GitHub API to re-enable itself (`actions: write`), so GitHub's 60-day inactivity auto-disable doesn't silently stop deploys. Live dashboard: https://benbutler55.github.io/electricity-usage/
- **Resilient fetch**: the Octopus client sends a descriptive `User-Agent` and retries transient 403/429/5xx with jittered backoff (honouring `Retry-After`). If account discovery or any critical dataset (`prices`, `consumption`, `30d history`) fails transiently, `fetch_data.py` exits with code `75` so the workflow keeps the **last successful deploy** and emits a `::warning::` rather than shipping missing JSON files. A genuine `401` (bad/revoked key) still fails loudly.
- **Meter data lag**: Smart meter readings flow through the DCC and arrive at Octopus ~24–48h after the consumption period. The dashboard handles this gracefully — consumption sections show available data and label the lag.
- **Agile price publication**: Tomorrow's half-hourly prices are published daily between 4pm and 8pm. The battery optimiser's live *schedule* shows tomorrow once available, falling back to today's remaining prices.
- **Battery savings & backtest**: `saving = effectiveKwh × (avgPeakRate − avgChargeRate ÷ efficiency)`, capped by actual/typical consumption and by each battery's continuous `output_kw` (charge energy bounded separately by `charge_rate_kw`). Monthly savings & payback use a **30-day backtest** against your actual half-hourly meter usage and historical Agile/Cosy prices when available, avoiding single-day Agile volatility.
- **Comparison tariffs**: `discover_comparison_tariffs()` queries Octopus `/v1/products/` to resolve the latest open residential import product slug for Go, Cosy, Intelligent Flux, and Flexible, falling back to pinned slugs if discovery fails.
- **Battery catalogue**: `BATTERY_CATALOG` in `scripts/fetch_data.py` carries `output_kw` (continuous discharge power), `whole_home`, and AC round-trip `efficiency`. Update `BATTERY_PRICES_VERIFIED` alongside `BATTERY_CATALOG` when refreshing manufacturer pricing.
- **Discharge-power warning**: `assessOutputPower` flags a battery whose `output_kw` is below the home's busiest **expensive-rate** hour (`peakDemandKw` converts 30-minute heatmap `avg_kwh` to hourly kW via `× 2` and excludes cheap overnight charging windows). Conservatism is controlled by `PEAK_POWER_SAFETY_FACTOR` in `src/lib/agileZones.ts`.
