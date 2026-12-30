import { translate } from "../../i18n.js";
import React from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { formatMoney, formatShortfallDuration } from "../../utils/formatters";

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
            <span className="kpi-label">{translate("Projected spending")}</span>
            {scorecard.plan_success ? (
              <span className="kpi-val text-positive" style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                <CheckCircle2 size={20} /> {translate("Fully funded")}
              </span>
            ) : (
              <span className="kpi-val text-negative" style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                <AlertTriangle size={20} /> {translate("Shortfall at age {age}", { age: scorecard.shortfall_age })}
              </span>
            )}
            {shortfall ? (
              <>
                <span className="kpi-sub">{shortfall.first_year} · {formatMoney(shortfall.first_amount)} {translate("in today’s dollars")}</span>
                <span className="kpi-sub">
                  {formatShortfallDuration(shortfall)}
                </span>
              </>
            ) : scorecard.plan_success && <span className="kpi-sub">{translate("Spending target covered every year in this projection.")}</span>}
          </div>

          <div className="kpi-card">
            <span className="kpi-label">{translate("First portfolio depletion")}</span>
            <span className="kpi-val">{scorecard.first_depletion_age == null ? translate("None") : `${translate("Age")} ${scorecard.first_depletion_age}`}</span>
            <span className="kpi-sub">{scorecard.first_depletion_age == null
              ? translate("The liquid portfolio stays above $0 at year-end.")
              : translate("The liquid portfolio reached $0 at the end of {year}.", { year: scorecard.first_depletion_year })}</span>
          </div>

          <div className="kpi-card">
            <span className="kpi-label">{translate("Avg Monthly After-Tax Income")}</span>
            <span className="kpi-val">{formatMoney(scorecard.average_monthly_after_tax_income)}</span>
            <span className="kpi-sub">
              {translate("Annual:")} <strong className="num">{formatMoney(scorecard.average_monthly_after_tax_income * 12)}</strong>
            </span>
          </div>

          <div className="kpi-card">
            <span className="kpi-label">{translate("Lifetime Taxes & Clawbacks")}</span>
            <span className="kpi-val" style={{ color: "var(--warning-text)" }}>{formatMoney(scorecard.total_lifetime_taxes_paid)}</span>
            <span className="kpi-sub">
              {translate("Fed:")} {formatMoney(scorecard.total_federal_tax_paid)} {translate("· QC:")} {formatMoney(scorecard.total_quebec_tax_paid)}
            </span>
          </div>

          <div className="kpi-card">
            <span className="kpi-label">{translate("Net After-Tax Estate (Age {age})", { age: plan.household.primary.life_expectancy_age })}</span>
            <span className="kpi-val" style={{ color: "var(--accent-secondary)" }}>{formatMoney(scorecard.net_after_tax_estate)}</span>
            {scorecard.estate_liquidity_warning ? (
              <span className="badge negative" style={{ alignSelf: "flex-start", marginTop: "0.2rem" }}>
                {translate("Warning: Liquid Estate Shortfall")}
              </span>
            ) : (
              <span className="kpi-sub">
                {translate("Terminal Tax Bill:")} {formatMoney(scorecard.terminal_tax_bill)}
              </span>
            )}
          </div>
        </section>
      )}

      {/* STRATEGY COMPARISON SANDBOX DELTA CARDS (MODULE 7.3) */}
      {comparison && (
        <section className="panel" style={{ marginBottom: "1.5rem", background: "var(--bg-subtle)" }}>
          <div className="panel-header">
            <h3>{translate("Strategy Optimization Sandbox: Meltdown vs. Baseline")}</h3>
          </div>
          <p className="fine" style={{ marginBottom: "1rem" }}>
            {translate("Direct financial delta comparing standard ad-hoc withdrawals against systematic RRSP Meltdown targeting lower combined brackets and OAS clawback shielding:")}
          </p>
          <div className="kpi-grid">
            <div className="kpi-card">
              <span className="kpi-label">{translate("Lifetime Tax Savings")}</span>
              <span className={`kpi-val ${comparison.taxes_saved >= 0 ? "text-positive" : "text-negative"}`}>
                {comparison.taxes_saved >= 0 ? `+${formatMoney(comparison.taxes_saved)}` : formatMoney(comparison.taxes_saved)}
              </span>
              <span className="kpi-sub">{translate("Saved across retirement lifecycle")}</span>
            </div>

            <div className="kpi-card">
              <span className="kpi-label">{translate("Net Estate Preservation Delta")}</span>
              <span className={`kpi-val ${comparison.final_estate_delta >= 0 ? "text-positive" : "text-negative"}`}>
                {comparison.final_estate_delta >= 0 ? `+${formatMoney(comparison.final_estate_delta)}` : formatMoney(comparison.final_estate_delta)}
              </span>
              <span className="kpi-sub">{translate("Additional wealth transferred to heirs")}</span>
            </div>

            <div className="kpi-card">
              <span className="kpi-label">{translate("Baseline Taxes")}</span>
              <span className="kpi-val" style={{ color: "var(--text-muted)" }}>{formatMoney(comparison.baseline_lifetime_taxes)}</span>
              <span className="kpi-sub">{translate("Without meltdown strategy")}</span>
            </div>

            <div className="kpi-card">
              <span className="kpi-label">{translate("Optimized Taxes")}</span>
              <span className="kpi-val" style={{ color: "var(--accent)" }}>{formatMoney(comparison.optimized_lifetime_taxes)}</span>
              <span className="kpi-sub">{translate("With systematic meltdown")}</span>
            </div>
          </div>
        </section>
      )}

    </>
  );
}
