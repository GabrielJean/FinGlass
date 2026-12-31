import { optimizerMessage } from "../../utils/optimizerMessages";
import { locale, translate } from "../../i18n.js";
import React, { useEffect, useRef, useState } from "react";
import { api } from "../../api";
import { percentage } from "./RetirementFigures";
import "./RetirementOptimizer.css";

const moneyOptions = { style: "currency", currency: "CAD", maximumFractionDigits: 0 };
const dollars = new Intl.NumberFormat(locale, moneyOptions);
const money = value => Number.isFinite(value) ? dollars.format(value) : translate("Not available");
const signedMoney = new Intl.NumberFormat(locale, { ...moneyOptions, signDisplay: "exceptZero" });
const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
const signedNumber = new Intl.NumberFormat(locale, { maximumFractionDigits: 2, signDisplay: "exceptZero" });

const goals = {
  retirement_age: {
    label: translate("Earliest retirement age"),
    description: translate("Find the earliest age you can retire while meeting your success target."),
    rows: [[translate("Your retirement age"), ({ retirement_age }) => retirement_age]],
  },
  spending: {
    label: translate("Highest monthly spending"),
    description: translate("Find the highest monthly spending for your first retirement phase, in today’s dollars."),
    rows: [[translate("Monthly spending in the first phase"), ({ monthly_spending }) => money(monthly_spending)]],
  },
  savings: {
    label: translate("Additional savings needed"),
    description: translate("Find the smallest amount to add today to your non-registered savings to reach your target."),
    rows: [[translate("Additional upfront savings"), ({ additional_savings }) => money(additional_savings)]],
  },
  benefits: {
    label: translate("QPP and OAS start ages"),
    description: translate("Compare start ages for your own QPP and OAS benefits."),
    rows: [
      [translate("Your QPP start age"), ({ qpp_start_age }) => qpp_start_age],
      [translate("Your OAS start age"), ({ oas_start_age }) => oas_start_age],
    ],
  },
  withdrawals: {
    label: translate("Withdrawal strategy"),
    description: translate("Find the withdrawal strategy with the lowest projected lifetime taxes among options that meet your target."),
    rows: [
      [translate("Withdrawal strategy"), ({ mode }) => mode === "RRSP_MELTDOWN" ? translate("Earlier RRSP withdrawals") : translate("Withdraw as needed")],
      [translate("Withdrawal order"), ({ withdrawal_priority }) => withdrawal_priority === "CLAWBACK_SHIELD" ? translate("Clawback shield") : translate("Standard")],
      [translate("Income target for earlier withdrawals"), ({ mode, target_taxable_ceiling_type }) => {
        if (mode !== "RRSP_MELTDOWN") return "—";
        return target_taxable_ceiling_type === "OAS_CLAWBACK"
          ? translate("OAS recovery threshold") : translate("Top of first Québec tax bracket");
      }],
    ],
  },
};

const benefitObjectives = {
  success: translate("Highest simulation success"),
  estate: translate("Largest after-tax estate"),
  taxes: translate("Lowest lifetime taxes"),
};

function summarizeTrials({ success_rate, successful_trials, total_trials }) {
  return (
    <>
      {percentage(success_rate)}
      {successful_trials != null && total_trials != null && <small>{translate("{count} of {total} trials", {
        count: number.format(successful_trials), total: number.format(total_trials),
      })}</small>}
    </>
  );
}

function OptimizerResults({ outcome, onInspect }) {
  const { goal, target, benefit_objective, screening_trials, confirmation_trials, screened_candidates,
    confirmed_candidates, search_range, assumptions, baseline, result, meets_target, gap_percentage_points } = outcome;
  const { label, rows } = goals[goal];
  const changed = Object.keys(result.changes).length > 0;
  const changeFromBase = (key, formatter = signedMoney, suffix = "") =>
    Number.isFinite(result[key]) && Number.isFinite(baseline[key])
      ? formatter.format(result[key] - baseline[key]) + suffix : "—";
  const metrics = [
    [translate("Trials that funded spending"), summarizeTrials, changeFromBase("success_rate", signedNumber, " pp")],
    [translate("Lifetime taxes and benefit reductions"), ({ lifetime_taxes }) => money(lifetime_taxes),
      changeFromBase("lifetime_taxes")],
    [translate("After-tax estate"), ({ after_tax_estate }) => money(after_tax_estate),
      changeFromBase("after_tax_estate")],
  ];

  return (
    <section className="retirement-optimizer-results" aria-labelledby="retirement-optimizer-result-heading">
      <header>
        <h3 id="retirement-optimizer-result-heading">{label}</h3>
        <p role="status" className="retirement-optimizer-outlook" data-meets-target={meets_target}>
          {meets_target
            ? translate("The best confirmed option meets the {target}% target.", { target: number.format(target) })
            : translate("The best confirmed option falls {gap} percentage points short of the {target}% target.", {
                gap: number.format(gap_percentage_points), target: number.format(target),
              })}
        </p>
        {goal === "benefits" && <p className="fine">{translate("Ranked by {objective}.", { objective: benefitObjectives[benefit_objective].toLocaleLowerCase(locale) })}</p>}
      </header>
      <div className="table-wrap retirement-optimizer-comparison" tabIndex={0} role="region" aria-label={translate("Optimizer comparison")}>
        <table>
          <thead>
            <tr>
              <th scope="col">{translate("Metric")}</th>
              <th scope="col">{translate("Current draft")}</th>
              <th scope="col">{translate("Best confirmed option")}</th>
              <th scope="col">{translate("Change")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([name, format]) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                <td>{format(baseline.values)}</td>
                <td>{format(result.values)}</td>
                <td>—</td>
              </tr>
            ))}
            {metrics.map(([name, format, change]) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                <td>{format(baseline)}</td>
                <td>{format(result)}</td>
                <td>{change}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="fine">{translate("Taxes and estate use the deterministic projection in today’s dollars. Success changes are in percentage points (pp).")}</p>
      <details className="retirement-optimizer-method">
        <summary>{translate("Search range and assumptions")}</summary>
        <p>{optimizerMessage(search_range)}</p>
        <p>{translate("Screened {count} options using {trials} trials each. Compared {finalists} options using {confirmations} confirmation trials each.", {
          count: number.format(screened_candidates),
          trials: number.format(screening_trials),
          finalists: number.format(confirmed_candidates),
          confirmations: number.format(confirmation_trials),
        })}</p>
        <h4>{translate("Assumptions")}</h4>
        <ul>{assumptions.map((assumption) => <li key={assumption}>{optimizerMessage(assumption)}</li>)}</ul>
      </details>
      {changed ? (
        <button type="button" className="secondary" onClick={() => onInspect(result.changes, label)}>
          {translate("Inspect as scenario")}
        </button>
      ) : <p className="fine">{translate("The best confirmed option matches your current draft.")}</p>}
    </section>
  );
}

export function RetirementOptimizer({ plan, onInspect }) {
  const [options, setOptions] = useState({ goal: "retirement_age", target: 90, benefitObjective: "success" });
  const [run, setRun] = useState(null);
  const request = useRef(null);
  const { goal, target, benefitObjective } = options;

  useEffect(() => () => {
    if (request.current?.plan === plan) request.current.controller.abort();
  }, [plan]);

  function cancel() {
    request.current?.controller.abort();
    request.current = null;
    setRun(null);
  }

  function changeOption(key, value) {
    cancel();
    setOptions((current) => ({ ...current, [key]: value }));
  }

  async function optimize(event) {
    event.preventDefault();
    request.current?.controller.abort();
    const controller = new AbortController();
    request.current = { plan, controller };
    setRun({ plan, loading: true });
    try {
      const outcome = await api.retirement.optimize({ plan_data: plan, goal, target, benefit_objective: benefitObjective },
        controller.signal);
      if (!controller.signal.aborted) setRun({ plan, outcome });
    } catch (error) {
      if (!controller.signal.aborted) setRun({ plan, error: error.message || translate("Could not run the optimizer. Try again.") });
    } finally {
      if (request.current?.controller === controller) request.current = null;
    }
  }

  const primary = plan.household.primary;
  const currentRun = run?.plan === plan ? run : null;
  return (
    <section className="panel retirement-optimizer" aria-labelledby="retirement-optimizer-heading">
      <header className="panel-header">
        <div>
          <h2 id="retirement-optimizer-heading">{translate("Retirement optimizer")}</h2>
          <p className="fine">{translate("Current draft · Ages {start}–{end} · Today’s dollars", { start: primary.current_age, end: primary.life_expectancy_age })}</p>
        </div>
      </header>
      <form className="retirement-optimizer-form" onSubmit={optimize}>
        <div className="form-grid-3">
          <label>{translate("Goal")}
            <select value={goal} onChange={(event) => changeOption("goal", event.target.value)}>
              {Object.entries(goals).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label>{translate("Simulation success target")}
            <select value={target} onChange={(event) => changeOption("target", Number(event.target.value))}>
              {[80, 90, 95, 99].map((value) => <option key={value} value={value}>{percentage(value)}</option>)}
            </select>
          </label>
          {goal === "benefits" && (
            <label>{translate("Benefit objective")}
              <select value={benefitObjective} onChange={(event) => changeOption("benefitObjective", event.target.value)}>
                {Object.entries(benefitObjectives).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          )}
        </div>
        <p className="fine">{goals[goal].description}</p>
        <div className="retirement-optimizer-actions">
          <button type="submit" disabled={currentRun?.loading}>{translate("Run optimizer")}</button>
          {currentRun?.loading && <button type="button" className="secondary" onClick={cancel}>{translate("Cancel")}</button>}
        </div>
      </form>
      {currentRun?.loading && <p className="fine" role="status">{translate("Testing options against your current draft. This may take a moment.")}</p>}
      {currentRun?.error && <p className="error-banner" role="alert">{currentRun.error}</p>}
      {currentRun?.outcome && <OptimizerResults outcome={currentRun.outcome} onInspect={onInspect} />}
    </section>
  );
}
