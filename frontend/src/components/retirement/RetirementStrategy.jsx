import { SortHeader, useTableSort } from "../TableSort";
import { translate } from "../../i18n.js";
import React from "react";
import { ArrowRightLeft } from "lucide-react";
import { EmptyState } from "../EmptyState";
import { amount, Figures, ProjectionPeriod } from "./RetirementFigures";

function scenarioOutlook(age) {
  if (age === undefined) return translate("Not available");
  return age === null ? translate("Funded throughout projection") : translate("Shortfall at age {age}", { age });
}

export function RetirementStrategy({ plan, comparison, simulating, onCalculate, onApply, onTargetChange }) {
  const sort = useTableSort();
  const mode = plan.strategy.mode;
  const target = plan.strategy.target_taxable_ceiling_type;
  const schedule = comparison?.withdrawal_schedule ?? [];

  return (
    <div className="retirement-strategy stack">
      <section className="panel retirement-strategy-controls" aria-labelledby="rrsp-meltdown-heading">
        <header className="retirement-section-heading">
          <div>
            <h2 id="rrsp-meltdown-heading">{translate("RRSP meltdown plan")} <ProjectionPeriod rows={schedule} /></h2>
            <p>{translate("The model uses the income target to size earlier withdrawals. It is a planning estimate, and your actual tax and benefits may differ.")}</p>
          </div>
          <fieldset className="strategy-target">
            <legend>{translate("Target income for earlier withdrawals")}</legend>
            {[
              ["BRACKET_2", translate("Top of the first Québec tax bracket")],
              ["OAS_CLAWBACK", translate("Old Age Security recovery threshold")],
            ].map(([value, label]) => (
              <label key={value}>
                <input type="radio" name="withdrawal-target" value={value} checked={target === value}
                  onChange={() => onTargetChange(value)} />
                {label}
              </label>
            ))}
          </fieldset>
        </header>
        {comparison ? (
          <>
            <div className="strategy-difference">
              <h3>{translate("Earlier withdrawals compared with withdrawals as needed")}</h3>
              <Figures rows={[
                [translate("Change in lifetime taxes and benefit reductions"), amount(Number.isFinite(comparison.taxes_saved) ? -comparison.taxes_saved : null)],
                [translate("Change in after-tax estate"), amount(comparison.final_estate_delta)],
              ]} />
              <p>{translate("Taxes include OAS recovery and exclude terminal taxes. All amounts use each year’s dollars.")}</p>
            </div>
            <div className="retirement-scenarios">
              {[
                {
                  key: "STANDARD", title: translate("Withdraw as needed"), description: translate("The usual withdrawal order covers spending and required withdrawals."),
                  taxes: comparison.baseline_lifetime_taxes, estate: comparison.baseline_final_estate, shortfall: comparison.baseline_shortfall_age,
                },
                {
                  key: "RRSP_MELTDOWN", title: translate("Make earlier withdrawals"), description: translate("The model can draw extra from registered savings in years with room under the income target."),
                  taxes: comparison.optimized_lifetime_taxes, estate: comparison.optimized_final_estate, shortfall: comparison.meltdown_shortfall_age,
                },
              ].map(({ key, title, description, taxes, estate, shortfall }) => (
                <article className="retirement-scenario" data-selected={mode === key} key={key}>
                  <h3>{title}</h3>
                  <p>{description}</p>
                  <dl>
                    <div><dt>{translate("Lifetime taxes and benefit reductions")}</dt><dd>{amount(taxes)}</dd></div>
                    <div><dt>{translate("Estimated estate after tax")}</dt><dd>{amount(estate)}</dd></div>
                    <div><dt>{translate("Spending outlook")}</dt><dd>{scenarioOutlook(shortfall)}</dd></div>
                  </dl>
                  <button className={key === mode ? "secondary" : ""} type="button" disabled={simulating || key === mode}
                    onClick={() => onApply(key)}>
                    {key === mode ? translate("Selected") : key === "STANDARD" ? translate("Use withdrawals as needed") : translate("Use this meltdown plan")}
                  </button>
                </article>
              ))}
            </div>
          </>
        ) : (
          <EmptyState icon={ArrowRightLeft}>
            <p>{translate("Calculate the plan to compare lifetime taxes, estate value, and the withdrawal schedule.")}</p>
            <button type="button" onClick={onCalculate} disabled={simulating}>{simulating ? translate("Calculating…") : translate("Calculate comparison")}</button>
          </EmptyState>
        )}
      </section>

      {schedule.length > 0 && (
        <details className="panel retirement-schedule" open>
          <summary>{translate("Year-by-year withdrawal plan")}</summary>
          <p>{translate("These are total projected withdrawals from RRSP, RRIF, and life income funds for the household. Amounts are in each year’s dollars.")}</p>
          <div className="table-wrap table-scroll retirement-schedule-table" tabIndex={0} role="region" aria-label={translate("Projected withdrawal schedule")}>
            <table>
              <thead>
                <tr>
                  <SortHeader sort={sort} column={0}>{translate("Year")}</SortHeader>
                  <SortHeader sort={sort} column={1}>{translate("Your age")}</SortHeader>
                  <SortHeader sort={sort} column={2} className="num">{translate("As needed")}</SortHeader>
                  <SortHeader sort={sort} column={3} className="num">{translate("Earlier withdrawals")}</SortHeader>
                </tr>
              </thead>
              <tbody>
                {sort.ordered(schedule, [row => row.year, row => row.age, row => row.baseline_registered_withdrawals, row => row.meltdown_registered_withdrawals]).map((row) => (
                  <tr key={row.year}>
                    <th scope="row">{row.year}</th><td>{row.age}</td>
                    <td className="num">{amount(row.baseline_registered_withdrawals)}</td>
                    <td className="num">{amount(row.meltdown_registered_withdrawals)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}
