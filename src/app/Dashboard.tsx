import { StatusBar } from '../components/header/StatusBar'
import { Shell } from '../components/layout/Shell'
import { SectionGrid } from '../components/layout/SectionGrid'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { TodaySummaryCard } from '../components/cards/TodaySummaryCard'
import { CostAnalysisCard } from '../components/cards/CostAnalysisCard'
import { MonthlySummaryCard } from '../components/cards/MonthlySummaryCard'
import { AgileLineChart } from '../components/charts/AgileLineChart'
import { ConsumptionOverlay } from '../components/charts/ConsumptionOverlay'
import { DailyCostBarChart } from '../components/charts/DailyCostBarChart'
import { HeatmapGrid } from '../components/charts/HeatmapGrid'
import { BatteryOptimiser } from '../components/battery/BatteryOptimiser'
import { TariffComparisonPanel } from '../components/tariffs/TariffComparisonPanel'

export default function Dashboard() {
  return (
    <>
      <ErrorBoundary compact title="Status Bar">
        <StatusBar />
      </ErrorBoundary>
      <Shell>
        <div className="mt-6">
          <ErrorBoundary compact title="Today Summary">
            <TodaySummaryCard />
          </ErrorBoundary>
        </div>

        <SectionGrid cols={2}>
          <ErrorBoundary compact title="Agile Prices">
            <AgileLineChart />
          </ErrorBoundary>
          <ErrorBoundary compact title="Consumption vs Price">
            <ConsumptionOverlay />
          </ErrorBoundary>
        </SectionGrid>

        <SectionGrid cols={1}>
          <ErrorBoundary compact title="Tariff Comparison">
            <TariffComparisonPanel />
          </ErrorBoundary>
        </SectionGrid>

        <SectionGrid cols={2}>
          <ErrorBoundary compact title="Daily Cost">
            <DailyCostBarChart />
          </ErrorBoundary>
          <ErrorBoundary compact title="Cost Analysis">
            <CostAnalysisCard />
          </ErrorBoundary>
        </SectionGrid>

        <SectionGrid cols={1}>
          <ErrorBoundary compact title="Price by Time of Day">
            <HeatmapGrid />
          </ErrorBoundary>
        </SectionGrid>

        <SectionGrid cols={1}>
          <ErrorBoundary compact title="Battery Optimiser">
            <BatteryOptimiser />
          </ErrorBoundary>
        </SectionGrid>

        <SectionGrid cols={1}>
          <ErrorBoundary compact title="Monthly Summary">
            <MonthlySummaryCard />
          </ErrorBoundary>
        </SectionGrid>
      </Shell>
    </>
  )
}
