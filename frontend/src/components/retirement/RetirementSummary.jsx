import { translate } from "../../i18n.js";
import React from "react";
import { ArrowRight } from "lucide-react";
import { formatMoney, formatPercent } from "../../utils/formatters";

export function RetirementSummary({ plan, result, isExample, simulating, onSetup, onStrategy, onAnalysis }) {
  const primary = plan.household.primary;
  const scorecard = result?.scorecard;
  const shortfall = scorecard?.shortfall;
  const retirementIndex = result?.audit_table?.findIndex(row => row.age_primary >= primary.retirement_age) ?? -1;
  const first = result?.audit_table?.[retirementIndex];
  const inflation = plan.macro.general_inflation;
  const hasMonthlyProjection = Number.isFinite(first?.actual_after_tax_cash) && Number.isFinite(first?.target_spending);
  const gap = first?.cash_gap ?? (first?.target_spending - first?.actual_after_tax_cash);
  const shortfallTolerance = (1 + (inflation ?? 0)) ** retirementIndex;
  const outlook = scorecard?.shortfall_age != null
    ? translate("Spending shortfall at age {age}", { age: scorecard.shortfall_age })
    : scorecard?.plan_success === true ? translate("Spending funded throughout the projection")
    : translate("Retirement outlook");

  return (
    <div className="retirement-overview stack">
      <section className="retirement-hero" aria-labelledby="retirement-overview-heading">
        <div>
          <span>{isExample ? translate("Example projection") : translate("Base plan")}</span>
          <h2 id="retirement-overview-heading">{outlook}</h2>
          {shortfall?.first_year != null && Number.isFinite(shortfall.first_amount) && (
            <p>{translate("The projected annual shortfall in {year} is {amount} in today’s dollars.", {
              year: shortfall.first_year, amount: formatMoney(shortfall.first_amount),
            })}</p>
          )}
          {scorecard?.first_depletion_age != null && <p>{translate("The liquid portfolio reaches $0 at year-end at age {age}.", { age: scorecard.first_depletion_age })}</p>}
          {isExample && <p>{translate("This example uses sample ages, income, savings, and spending. Replace them with your own estimates to see what retirement could look like.")}</p>}
          <button type="button" onClick={onSetup}>
            {isExample ? translate("Set up my plan") : translate("Update my plan")} <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
        <dl className="retirement-horizon">
          <div><dt>{translate("Assumed retirement age")}</dt><dd>{primary.retirement_age}</dd></div>
          <div><dt>{translate("Projection ends at age")}</dt><dd>{primary.life_expectancy_age}</dd></div>
          <div><dt>{translate("Annual inflation")}</dt><dd>{Number.isFinite(inflation) ? formatPercent(inflation * 100) : translate("Not available")}</dd></div>
        </dl>
      </section>

      <section className="retirement-projection panel" aria-labelledby="retirement-projection-heading">
        <header className="retirement-section-heading">
          <div>
            <h2 id="retirement-projection-heading">{translate("Monthly cash and spending")}</h2>
            {first && <p>{translate("First year at or after retirement · Age {age} · {year} dollars", { age: first.age_primary, year: first.year })}</p>}
          </div>
          <button className="secondary" type="button" disabled={!result} onClick={onAnalysis}>{translate("View year-by-year results")}</button>
        </header>
        {hasMonthlyProjection ? (
          <>
            <dl className="retirement-monthly">
              <div><dt>{translate("Cash after tax")}</dt><dd>{formatMoney(first.actual_after_tax_cash / 12)}</dd></div>
              <div><dt>{translate("Spending target")}</dt><dd>{formatMoney(first.target_spending / 12)}</dd></div>
            </dl>
            <p>{translate("Includes withdrawals from savings.")} {gap > shortfallTolerance
              ? translate("The projected monthly shortfall is {amount}.", { amount: formatMoney(gap / 12) })
              : translate("Projected cash covers the target in this year.")}</p>
            <p className="fine">{translate("Results depend on your assumptions. Actual income, expenses, and investment returns will vary.")}</p>
          </>
        ) : (
          <p role="status">{simulating ? translate("Calculating base plan…")
            : first ? translate("Monthly figures are incomplete. Review the year-by-year results.")
            : scorecard ? translate("The projection has no years after your selected retirement age.")
            : translate("Recalculate to see your projection.")}</p>
        )}
      </section>

      <section className="retirement-strategy-link panel">
        <div>
          <h2>{translate("When should I draw from my RRSP?")}</h2>
          <p>{translate("Compare taking money as needed with a plan that spreads taxable withdrawals over more years.")}</p>
        </div>
        <button type="button" className="secondary" onClick={onStrategy}>{translate("Compare RRSP plans")} <ArrowRight size={16} aria-hidden="true" /></button>
      </section>
    </div>
  );
}
