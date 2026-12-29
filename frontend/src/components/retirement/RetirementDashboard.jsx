import React from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { formatMoney } from "../../utils/formatters";

export function RetirementScorecard({ plan, result }) {
  const scorecard = result?.scorecard;
  const shortfall = scorecard?.shortfall;
  const comparison = result?.comparison;
  return (
    <>
      {/* MODULE 7.1: EXECUTIVE SCORECARD HEADER */}
      {scorecard && (
        <section className="kpi-grid">
          <div className="kpi-card">
            <span className="kpi-label">Projected spending</span>
            {scorecard.plan_success ? (
              <span className="kpi-val text-positive" style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                <CheckCircle2 size={20} /> Fully funded
              </span>
            ) : (
              <span className="kpi-val text-negative" style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                <AlertTriangle size={20} /> Shortfall at age {scorecard.shortfall_age}
              </span>
            )}
            {shortfall ? (
              <>
                <span className="kpi-sub">{shortfall.first_year} · {formatMoney(shortfall.first_amount)} in today’s dollars</span>
                <span className="kpi-sub">
                  {shortfall.first_episode_years} {shortfall.first_episode_years === 1 ? "year" : "years"} initially · {shortfall.years_affected} {shortfall.years_affected === 1 ? "year" : "years"} total
                </span>
              </>
            ) : scorecard.plan_success && <span className="kpi-sub">Spending target covered every year in this projection.</span>}
          </div>

          <div className="kpi-card">
            <span className="kpi-label">First portfolio depletion</span>
            <span className="kpi-val">{scorecard.first_depletion_age == null ? "None" : `Age ${scorecard.first_depletion_age}`}</span>
            <span className="kpi-sub">{scorecard.first_depletion_age == null
              ? "The liquid portfolio stays above $0 at year-end."
              : `The liquid portfolio reached $0 at the end of ${scorecard.first_depletion_year}.`}</span>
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
