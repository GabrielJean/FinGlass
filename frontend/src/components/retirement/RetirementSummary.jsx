import React from "react";
import { ArrowRight, CalendarDays, ChartNoAxesCombined, Wallet } from "lucide-react";
import { EmptyState } from "../EmptyState";
import { formatMoney } from "../../utils/formatters";

function MonthlyValue({ value }) {
  return (
    <div className="retirement-monthly">
      <strong>{formatMoney(value / 12)}</strong>
      <span>/ month</span>
    </div>
  );
}

export function RetirementSummary({ plan, result, isExample, onSetup, onStrategy, onAnalysis }) {
  const primary = plan.household.primary;
  const scorecard = result?.scorecard;
  const shortfall = scorecard?.shortfall;
  const retirementIndex = result?.audit_table?.findIndex((row) => row.age_primary >= primary.retirement_age) ?? -1;
  const firstRetiredYear = result?.audit_table?.[retirementIndex];
  const hasMonthlyProjection = Boolean(firstRetiredYear);
  const gap = hasMonthlyProjection
    ? firstRetiredYear.cash_gap ?? (firstRetiredYear.target_spending - firstRetiredYear.actual_after_tax_cash) : 0;
  const shortfallTolerance = (1 + (plan.macro.general_inflation ?? 0)) ** retirementIndex;
  const largest = hasMonthlyProjection
    ? Math.max(firstRetiredYear.actual_after_tax_cash, firstRetiredYear.target_spending, 1)
    : 1;

  return (
    <div className="retirement-overview stack">
      <section className="retirement-hero" aria-labelledby="retirement-overview-heading">
        <div>
          <h2 id="retirement-overview-heading">{isExample ? "Start with your numbers" : "Can my savings cover retirement?"}</h2>
          <p>
            {isExample
              ? "This example uses sample ages, income, savings, and spending. Replace them with your own estimates to see what retirement could look like."
              : "See how your pensions and savings could support your spending, and where the plan may come under pressure."}
          </p>
          <button type="button" onClick={onSetup}>
            {isExample ? "Set up my plan" : "Update my plan"} <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="retirement-horizon">
          <CalendarDays size={21} aria-hidden="true" />
          <span>Assumed retirement age</span>
          <strong>{primary.retirement_age}</strong>
          <span>Projection runs to age {primary.life_expectancy_age}</span>
        </div>
      </section>

      <section className="retirement-projection panel" aria-labelledby="retirement-projection-heading">
        <header className="retirement-section-heading">
          <div>
            <h2 id="retirement-projection-heading">{isExample ? "Example projection" : "Your retirement projection"}</h2>
            <p>{hasMonthlyProjection ? `First year at or after retirement · Age ${firstRetiredYear.age_primary} · ${firstRetiredYear.year} dollars` : "Income, withdrawals, spending, and how long savings may last."}</p>
          </div>
          <button className="secondary" type="button" onClick={onAnalysis}>View year-by-year results</button>
        </header>

        {hasMonthlyProjection ? (
          <div className="retirement-projection-grid">
            <div className="retirement-projection-metrics">
              <div>
                <p>Cash after tax</p>
                <MonthlyValue value={firstRetiredYear.actual_after_tax_cash} />
                <div className="retirement-meter" aria-hidden="true">
                  <span style={{ width: `${Math.max(0, firstRetiredYear.actual_after_tax_cash) / largest * 100}%` }} />
                </div>
                <small>Includes withdrawals from savings.</small>
              </div>
              <div>
                <p>Spending target</p>
                <MonthlyValue value={firstRetiredYear.target_spending} />
                <div className="retirement-meter retirement-meter-spending" aria-hidden="true">
                  <span style={{ width: `${Math.max(0, firstRetiredYear.target_spending) / largest * 100}%` }} />
                </div>
                <small>{gap > shortfallTolerance ? `About ${formatMoney(gap / 12)} per month short in this year.` : "Projected cash covers the target in this year."}</small>
              </div>
            </div>
            {scorecard && (
              <div className="retirement-outlook">
                <ChartNoAxesCombined size={21} aria-hidden="true" />
                <h3>{scorecard.shortfall_age != null ? `Spending shortfall at age ${scorecard.shortfall_age}` : "Spending funded throughout the projection"}</h3>
                {shortfall && <p>The shortfall starts in {shortfall.first_year} at {formatMoney(shortfall.first_amount)} in today’s dollars.</p>}
                {scorecard.first_depletion_age != null && <p>The liquid portfolio reaches $0 at year-end at age {scorecard.first_depletion_age}.</p>}
                <p>Results depend on your assumptions. Actual income, expenses, and investment returns will vary.</p>
              </div>
            )}
          </div>
        ) : (
          <EmptyState icon={ChartNoAxesCombined}>
            <p>{scorecard ? "The projection has no years after your selected retirement age." : "Recalculate to see your projection."}</p>
          </EmptyState>
        )}
      </section>

      <section className="retirement-strategy-link panel">
        <Wallet size={22} aria-hidden="true" />
        <div>
          <h2>When should I draw from my RRSP?</h2>
          <p>Compare taking money as needed with a plan that spreads taxable withdrawals over more years.</p>
        </div>
        <button type="button" className="secondary" onClick={onStrategy}>Compare RRSP plans <ArrowRight size={16} aria-hidden="true" /></button>
      </section>
    </div>
  );
}
