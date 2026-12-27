import React, { useMemo } from "react";
import { Line } from "react-chartjs-2";
import { formatMoney } from "../../utils/formatters";
import { formatCompactMoney, useChartTheme } from "../charts/chartSetup";
import { ChartCard } from "../charts/ChartCard";

export function RetirementMonteCarlo({ plan, monteCarlo }) {
  const chartTheme = useChartTheme();
  const { CHART_COLORS, commonTooltipOptions } = chartTheme;
  const cashWedgeYears = plan.strategy.cash_wedge_years > 0 ? plan.strategy.cash_wedge_years : 2;
  const monteCarloChartData = useMemo(() => {
    if (!monteCarlo || !monteCarlo.years) return null;

    return {
      labels: monteCarlo.years.map((y) => String(y)),
      datasets: [
        {
          label: "90th Percentile (Favorable)",
          data: monteCarlo.percentiles["90th"],
          borderColor: CHART_COLORS.positive,
          backgroundColor: CHART_COLORS.lineFill,
          fill: "+1",
          tension: 0.3,
          borderWidth: 1.5,
        },
        {
          label: "50th Percentile (Median)",
          data: monteCarlo.percentiles["50th"],
          borderColor: CHART_COLORS.accent,
          backgroundColor: "transparent",
          tension: 0.3,
          borderWidth: 2.5,
        },
        {
          label: "10th Percentile (Stress Market)",
          data: monteCarlo.percentiles["10th"],
          borderColor: CHART_COLORS.negative,
          backgroundColor: CHART_COLORS.negativeLineFill,
          fill: "-1",
          tension: 0.3,
          borderWidth: 1.5,
        },
      ],
    };
  }, [chartTheme, monteCarlo]);

  if (!monteCarlo) return null;
  return (
    <section className="stack">
      <div className="kpi-grid" style={{ marginBottom: "1rem" }}>
        <div className="kpi-card">
          <span className="kpi-label">Monte Carlo Success Probability</span>
          <span
            className="kpi-val"
            style={{
              fontSize: "2rem",
              color: monteCarlo.probability_of_success >= 85 ? "var(--positive)" : "var(--warning-text)",
            }}
          >
            {monteCarlo.probability_of_success}%
          </span>
          <span className="kpi-sub">
            {monteCarlo.successful_trials} of {monteCarlo.total_trials} random trials solvent at age {plan.household.primary.life_expectancy_age}.
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Historical 2008 Crash Replay</span>
          <span
            className="kpi-val"
            style={{
              fontSize: "1.3rem",
              color: monteCarlo.crash_replay_success ? "var(--positive)" : "var(--negative)",
            }}
          >
            {monteCarlo.crash_replay_success ? "Survived -22% / -8% / +12%" : "Shortfall in Crash"}
          </span>
          <span className="kpi-sub">
            Ending liquid balance: <strong className="num">{formatMoney(monteCarlo.crash_replay_ending_balance)}</strong>
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">{cashWedgeYears}-Year Cash Wedge Resilience</span>
          <span className="kpi-val" style={{ color: "var(--accent)", fontSize: "1.3rem" }}>
            {formatMoney(monteCarlo.cash_wedge_ending_balance)}
          </span>
          <span className="kpi-sub">
            Shields equity sales during down market years.
          </span>
        </div>
      </div>

      {monteCarloChartData && (
        <ChartCard
          title="Monte Carlo Lifecycle Wealth Trajectories"
          subtitle="1,000 full lifecycle simulations showing 10th (poor markets), 50th (median), and 90th (strong markets) percentiles."
          badgeText="1,000 Trials"
          badgeVariant="success"
          height={400}
        >
          <Line
            data={monteCarloChartData}
            options={{
              responsive: true,
              color: CHART_COLORS.text,
              borderColor: CHART_COLORS.border,
              maintainAspectRatio: false,
              interaction: { mode: "index", intersect: false },
              plugins: {
                legend: { position: "top" },
                tooltip: {
                  ...commonTooltipOptions,
                  callbacks: {
                    label: (ctx) => `${ctx.dataset.label}: ${formatMoney(ctx.raw)}`,
                  },
                },
              },
              scales: {
                x: { grid: { color: CHART_COLORS.grid } },
                y: {
                  grid: { color: CHART_COLORS.grid },
                  ticks: { callback: (v) => formatCompactMoney(v) },
                },
              },
            }}
          />
        </ChartCard>
      )}
    </section>
  );
}
