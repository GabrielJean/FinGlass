import React, { useMemo } from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { Bar } from "react-chartjs-2";
import { formatMoney } from "../../utils/formatters";
import { formatCompactMoney, useChartTheme } from "../charts/chartSetup";
import { ChartCard } from "../charts/ChartCard";

export function RetirementScorecard({ plan, result }) {
  const scorecard = result?.scorecard;
  const comparison = result?.comparison;
  return (
    <>
      {/* MODULE 7.1: EXECUTIVE SCORECARD HEADER */}
      {scorecard && (
        <section className="kpi-grid">
          <div className="kpi-card">
            <span className="kpi-label">Plan Solvency Status</span>
            {scorecard.plan_success ? (
              <span className="kpi-val text-positive" style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                <CheckCircle2 size={20} /> Funded to {plan.household.primary.life_expectancy_age}
              </span>
            ) : (
              <span className="kpi-val text-negative" style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                <AlertTriangle size={20} /> Shortfall at Age {scorecard.shortfall_age}
              </span>
            )}
            <span className="kpi-sub">
              {scorecard.plan_success
                ? "Portfolio safely sustains target real spending."
                : "Deficit occurs before life expectancy; adjustments recommended."}
            </span>
          </div>

          <div className="kpi-card">
            <span className="kpi-label">Avg Monthly After-Tax Income</span>
            <span className="kpi-val">{formatMoney(scorecard.average_monthly_after_tax_income)}</span>
            <span className="kpi-sub">
              Annual: <strong className="num">{formatMoney(scorecard.average_monthly_after_tax_income * 12)}</strong>
            </span>
          </div>

          <div className="kpi-card">
            <span className="kpi-label">Lifetime Taxes & Clawbacks</span>
            <span className="kpi-val" style={{ color: "var(--warning-text)" }}>{formatMoney(scorecard.total_lifetime_taxes_paid)}</span>
            <span className="kpi-sub">
              Fed: {formatMoney(scorecard.total_federal_tax_paid)} · QC: {formatMoney(scorecard.total_quebec_tax_paid)}
            </span>
          </div>

          <div className="kpi-card">
            <span className="kpi-label">Net After-Tax Estate (Age {plan.household.primary.life_expectancy_age})</span>
            <span className="kpi-val" style={{ color: "var(--accent-secondary)" }}>{formatMoney(scorecard.net_after_tax_estate)}</span>
            {scorecard.estate_liquidity_warning ? (
              <span className="badge negative" style={{ alignSelf: "flex-start", marginTop: "0.2rem" }}>
                Warning: Liquid Estate Shortfall
              </span>
            ) : (
              <span className="kpi-sub">
                Terminal Tax Bill: {formatMoney(scorecard.terminal_tax_bill)}
              </span>
            )}
          </div>
        </section>
      )}

      {/* STRATEGY COMPARISON SANDBOX DELTA CARDS (MODULE 7.3) */}
      {comparison && (
        <section className="panel" style={{ marginBottom: "1.5rem", background: "var(--bg-subtle)" }}>
          <div className="panel-header">
            <h3>Strategy Optimization Sandbox: Meltdown vs. Baseline</h3>
          </div>
          <p className="fine" style={{ marginBottom: "1rem" }}>
            Direct financial delta comparing standard ad-hoc withdrawals against systematic RRSP Meltdown targeting lower combined brackets and OAS clawback shielding:
          </p>
          <div className="kpi-grid">
            <div className="kpi-card">
              <span className="kpi-label">Lifetime Tax Savings</span>
              <span className={`kpi-val ${comparison.taxes_saved >= 0 ? "text-positive" : "text-negative"}`}>
                {comparison.taxes_saved >= 0 ? `+${formatMoney(comparison.taxes_saved)}` : formatMoney(comparison.taxes_saved)}
              </span>
              <span className="kpi-sub">Saved across retirement lifecycle</span>
            </div>

            <div className="kpi-card">
              <span className="kpi-label">Net Estate Preservation Delta</span>
              <span className={`kpi-val ${comparison.final_estate_delta >= 0 ? "text-positive" : "text-negative"}`}>
                {comparison.final_estate_delta >= 0 ? `+${formatMoney(comparison.final_estate_delta)}` : formatMoney(comparison.final_estate_delta)}
              </span>
              <span className="kpi-sub">Additional wealth transferred to heirs</span>
            </div>

            <div className="kpi-card">
              <span className="kpi-label">Baseline Taxes</span>
              <span className="kpi-val" style={{ color: "var(--text-muted)" }}>{formatMoney(comparison.baseline_lifetime_taxes)}</span>
              <span className="kpi-sub">Without meltdown strategy</span>
            </div>

            <div className="kpi-card">
              <span className="kpi-label">Optimized Taxes</span>
              <span className="kpi-val" style={{ color: "var(--accent)" }}>{formatMoney(comparison.optimized_lifetime_taxes)}</span>
              <span className="kpi-sub">With systematic meltdown</span>
            </div>
          </div>
        </section>
      )}

    </>
  );
}

export function RetirementCashFlow({ plan, cashFlows }) {
  const chartTheme = useChartTheme();
  const { CHART_COLORS, CHART_PALETTE, commonTooltipOptions } = chartTheme;
  const cashFlowChartData = useMemo(() => {
    if (!cashFlows || !cashFlows.labels) return null;

    return {
      labels: cashFlows.labels,
      datasets: [
        {
          type: "line",
          label: "Target After-Tax Spending",
          data: cashFlows.target_spending,
          borderColor: CHART_COLORS.accent,
          backgroundColor: CHART_COLORS.accent,
          borderWidth: 2.5,
          tension: 0.2,
          yAxisID: "y",
          order: 1,
        },
        {
          type: "line",
          label: "Taxes & OAS Clawbacks",
          data: cashFlows.taxes_and_clawbacks,
          borderColor: CHART_COLORS.negative,
          backgroundColor: CHART_COLORS.negative,
          borderWidth: 2,
          borderDash: [5, 5],
          tension: 0.2,
          yAxisID: "y",
          order: 2,
        },
        {
          type: "bar",
          label: "QPP Pension",
          data: cashFlows.qpp,
          backgroundColor: CHART_COLORS.positive,
          stack: "inflow",
          order: 3,
        },
        {
          type: "bar",
          label: "OAS & GIS",
          data: cashFlows.oas_gis,
          backgroundColor: CHART_PALETTE[6],
          stack: "inflow",
          order: 4,
        },
        {
          type: "bar",
          label: "DB Pension",
          data: cashFlows.db_pension,
          backgroundColor: CHART_PALETTE[5],
          stack: "inflow",
          order: 5,
        },
        {
          type: "bar",
          label: "RRSP/RRIF/LIF",
          data: cashFlows.registered_withdrawals,
          backgroundColor: CHART_COLORS.secondary,
          stack: "inflow",
          order: 6,
        },
        {
          type: "bar",
          label: "Non-Registered",
          data: cashFlows.non_registered_withdrawals,
          backgroundColor: CHART_COLORS.warning,
          stack: "inflow",
          order: 7,
        },
        {
          type: "bar",
          label: "TFSA (Tax-Free)",
          data: cashFlows.tfsa_withdrawals,
          backgroundColor: CHART_COLORS.rose,
          stack: "inflow",
          order: 8,
        },
      ],
    };
  }, [chartTheme, cashFlows]);

  return (
    <section className="stack">
      {cashFlowChartData && (
        <ChartCard
          title="Annual Retirement Cash Flow & Inflow Composition"
          subtitle="Stacked bars denote annual income sources; lines track Target Spending and Annual Taxes."
          badgeText={`Age ${plan.household.primary.current_age} → ${plan.household.primary.life_expectancy_age}`}
          badgeVariant="info"
          height={440}
        >
          <Bar
            data={cashFlowChartData}
            options={{
              responsive: true,
              color: CHART_COLORS.text,
              borderColor: CHART_COLORS.border,
              maintainAspectRatio: false,
              interaction: {
                mode: "index",
                intersect: false,
              },
              plugins: {
                legend: {
                  position: "top",
                  labels: { boxWidth: 12, padding: 12 },
                },
                tooltip: {
                  ...commonTooltipOptions,
                  callbacks: {
                    label: (ctx) => `${ctx.dataset.label}: ${formatMoney(ctx.raw)}`,
                  },
                },
              },
              scales: {
                x: {
                  stacked: true,
                  grid: { color: CHART_COLORS.grid },
                },
                y: {
                  stacked: true,
                  grid: { color: CHART_COLORS.grid },
                  ticks: {
                    callback: (v) => formatCompactMoney(v),
                  },
                },
              },
            }}
          />
        </ChartCard>
      )}
    </section>
  );
}
