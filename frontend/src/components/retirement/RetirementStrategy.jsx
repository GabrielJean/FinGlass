import React from "react";
import { ArrowRightLeft } from "lucide-react";
import { EmptyState } from "../EmptyState";
import { formatMoney } from "../../utils/formatters";

function scenarioOutlook(age) {
  return age == null ? "Funded throughout projection" : `Shortfall at age ${age}`;
}

export function RetirementStrategy({ plan, comparison, simulating, onCalculate, onApply, onTargetChange }) {
  const mode = plan.strategy.mode;
  const target = plan.strategy.target_taxable_ceiling_type;
  const schedule = comparison?.withdrawal_schedule ?? [];

  return (
    <section className="retirement-strategy stack" aria-labelledby="rrsp-meltdown-heading">
      <header className="retirement-strategy-intro retirement-hero">
        <div>
          <h2 id="rrsp-meltdown-heading">RRSP meltdown plan</h2>
          <p>Compare taking money from your RRSP as needed with making some taxable withdrawals earlier. Earlier withdrawals can change when you pay tax and how much you have left later.</p>
        </div>
        <div className="retirement-horizon">
          <ArrowRightLeft size={21} aria-hidden="true" />
          <span>Selected strategy</span>
          <strong>{mode === "RRSP_MELTDOWN" ? "Earlier withdrawals" : "Withdraw as needed"}</strong>
        </div>
      </header>

      <section className="panel retirement-strategy-controls" aria-labelledby="retirement-compare-heading">
        <header className="retirement-section-heading">
          <div>
            <h2 id="retirement-compare-heading">Compare your options</h2>
            <p>The model uses the income target to size earlier withdrawals. It is a planning estimate, and your actual tax and benefits may differ.</p>
          </div>
          <label>
            Target income for earlier withdrawals
            <select value={target} onChange={(event) => onTargetChange(event.target.value)}>
              <option value="BRACKET_2">Top of the first Québec tax bracket</option>
              <option value="OAS_CLAWBACK">Old Age Security recovery threshold</option>
            </select>
          </label>
        </header>
        {comparison ? (
          <div className="retirement-scenarios">
            {[
              {
                key: "STANDARD", title: "Withdraw as needed", description: "The usual withdrawal order covers spending and required withdrawals.",
                taxes: comparison.baseline_lifetime_taxes, estate: comparison.baseline_final_estate, shortfall: comparison.baseline_shortfall_age,
              },
              {
                key: "RRSP_MELTDOWN", title: "Make earlier withdrawals", description: "The model can draw extra from registered savings in years with room under the income target.",
                taxes: comparison.optimized_lifetime_taxes, estate: comparison.optimized_final_estate, shortfall: comparison.meltdown_shortfall_age,
              },
            ].map(({ key, title, description, taxes, estate, shortfall }) => (
              <article className="retirement-scenario" data-selected={mode === key} key={key}>
                <h3>{title}</h3>
                <p>{description}</p>
                <dl>
                  <div><dt>Lifetime taxes and benefit reductions</dt><dd>{formatMoney(taxes)}</dd></div>
                  <div><dt>Estimated estate after tax</dt><dd>{formatMoney(estate)}</dd></div>
                  <div><dt>Spending outlook</dt><dd>{scenarioOutlook(shortfall)}</dd></div>
                </dl>
                <button className={key === mode ? "secondary" : ""} type="button" disabled={simulating || key === mode}
                  onClick={() => onApply(key)}>
                  {key === mode ? "Selected" : key === "STANDARD" ? "Use withdrawals as needed" : "Use this meltdown plan"}
                </button>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState icon={ArrowRightLeft}>
            <p>Calculate the plan to compare lifetime taxes, estate value, and the withdrawal schedule.</p>
            <button type="button" onClick={onCalculate} disabled={simulating}>{simulating ? "Calculating…" : "Calculate comparison"}</button>
          </EmptyState>
        )}
      </section>

      {schedule.length > 0 && (
        <details className="panel retirement-schedule" open>
          <summary>Year-by-year withdrawal plan</summary>
          <p>These are total projected withdrawals from RRSP, RRIF, and life income funds for the household. Amounts are in each year’s dollars.</p>
          <div className="table-wrap retirement-schedule-table" tabIndex={0} role="region" aria-label="Projected withdrawal schedule">
            <table>
              <thead><tr><th scope="col">Year</th><th scope="col">Your age</th><th scope="col" className="num">As needed</th><th scope="col" className="num">Earlier withdrawals</th></tr></thead>
              <tbody>
                {schedule.map((row) => (
                  <tr key={row.year}>
                    <td>{row.year}</td><td>{row.age}</td>
                    <td className="num">{formatMoney(row.baseline_registered_withdrawals)}</td>
                    <td className="num">{formatMoney(row.meltdown_registered_withdrawals)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}
