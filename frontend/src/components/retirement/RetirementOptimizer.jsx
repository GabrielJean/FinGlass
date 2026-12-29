import React, { useEffect, useRef, useState } from "react";
import { api } from "../../api";
import "./RetirementOptimizer.css";

const moneyOptions = { style: "currency", currency: "CAD", maximumFractionDigits: 0 };
const money = new Intl.NumberFormat("en-CA", moneyOptions);
const signedMoney = new Intl.NumberFormat("en-CA", { ...moneyOptions, signDisplay: "exceptZero" });
const number = new Intl.NumberFormat("en-CA", { maximumFractionDigits: 2 });
const signedNumber = new Intl.NumberFormat("en-CA", { maximumFractionDigits: 2, signDisplay: "exceptZero" });

const goals = {
  retirement_age: {
    label: "Earliest retirement age",
    description: "Find the earliest age you can retire while meeting your success target.",
    rows: [["Your retirement age", ({ retirement_age }) => retirement_age]],
  },
  spending: {
    label: "Highest monthly spending",
    description: "Find the highest monthly spending for your first retirement phase, in today’s dollars.",
    rows: [["Monthly spending in the first phase", ({ monthly_spending }) => money.format(monthly_spending)]],
  },
  savings: {
    label: "Additional savings needed",
    description: "Find the smallest amount to add today to your non-registered savings to reach your target.",
    rows: [["Additional upfront savings", ({ additional_savings }) => money.format(additional_savings)]],
  },
  benefits: {
    label: "QPP and OAS start ages",
    description: "Compare start ages for your own QPP and OAS benefits.",
    rows: [
      ["Your QPP start age", ({ qpp_start_age }) => qpp_start_age],
      ["Your OAS start age", ({ oas_start_age }) => oas_start_age],
    ],
  },
  withdrawals: {
    label: "Withdrawal strategy",
    description: "Find the withdrawal strategy with the lowest projected lifetime taxes among options that meet your target.",
    rows: [
      ["Withdrawal strategy", ({ mode }) => mode === "RRSP_MELTDOWN" ? "Earlier RRSP withdrawals" : "Withdraw as needed"],
      ["Withdrawal order", ({ withdrawal_priority }) => withdrawal_priority === "CLAWBACK_SHIELD" ? "Clawback shield" : "Standard"],
      ["Income target for earlier withdrawals", ({ mode, target_taxable_ceiling_type }) => {
        if (mode !== "RRSP_MELTDOWN") return "—";
        return target_taxable_ceiling_type === "OAS_CLAWBACK"
          ? "OAS recovery threshold" : "Top of first Québec tax bracket";
      }],
    ],
  },
};

const benefitObjectives = {
  success: "Highest simulation success",
  estate: "Largest after-tax estate",
  taxes: "Lowest lifetime taxes",
};

function summarizeTrials({ success_rate, successful_trials, total_trials }) {
  return (
    <>
      {number.format(success_rate)}%
      <small>{number.format(successful_trials)} of {number.format(total_trials)} trials</small>
    </>
  );
}

function OptimizerResults({ outcome, onInspect }) {
  const { goal, target, benefit_objective, screening_trials, confirmation_trials, screened_candidates,
    confirmed_candidates, search_range, assumptions, baseline, result, meets_target, gap_percentage_points } = outcome;
  const { label, rows } = goals[goal];
  const changed = Object.keys(result.changes).length > 0;
  const metrics = [
    ["Trials that funded spending", summarizeTrials, `${signedNumber.format(result.success_rate - baseline.success_rate)} pp`],
    ["Lifetime taxes and benefit reductions", ({ lifetime_taxes }) => money.format(lifetime_taxes),
      signedMoney.format(result.lifetime_taxes - baseline.lifetime_taxes)],
    ["After-tax estate", ({ after_tax_estate }) => money.format(after_tax_estate),
      signedMoney.format(result.after_tax_estate - baseline.after_tax_estate)],
  ];

  return (
    <section className="retirement-optimizer-results" aria-labelledby="retirement-optimizer-result-heading">
      <header>
        <h3 id="retirement-optimizer-result-heading">{label}</h3>
        <p role="status" className="retirement-optimizer-outlook" data-meets-target={meets_target}>
          {meets_target ? `The best confirmed option meets the ${target}% target.`
            : `The best confirmed option falls ${number.format(gap_percentage_points)} percentage points short of the ${target}% target.`}
        </p>
        {goal === "benefits" && <p className="fine">Ranked by {benefitObjectives[benefit_objective].toLowerCase()}.</p>}
      </header>
      <div className="table-wrap retirement-optimizer-comparison" tabIndex={0} role="region" aria-label="Optimizer comparison">
        <table>
          <thead>
            <tr>
              <th scope="col">Metric</th>
              <th scope="col">Current draft</th>
              <th scope="col">Best confirmed option</th>
              <th scope="col">Change</th>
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
      <p className="fine">Taxes and estate use the deterministic projection in today’s dollars. Success changes are in percentage points (pp).</p>
      <div className="retirement-optimizer-method">
        <h4>Search range</h4>
        <p>{search_range}</p>
        <p>Screened {number.format(screened_candidates)} options using {number.format(screening_trials)} trials each. Compared {number.format(confirmed_candidates)} options using {number.format(confirmation_trials)} confirmation trials each.</p>
        <h4>Assumptions</h4>
        <ul>{assumptions.map((assumption) => <li key={assumption}>{assumption}</li>)}</ul>
      </div>
      {changed ? (
        <button type="button" className="secondary" onClick={() => onInspect(result.changes, label)}>
          Inspect as scenario
        </button>
      ) : <p className="fine">The best confirmed option matches your current draft.</p>}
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
      if (!controller.signal.aborted) setRun({ plan, error: error.message || "Could not run the optimizer. Try again." });
    } finally {
      if (request.current?.controller === controller) request.current = null;
    }
  }

  const currentRun = run?.plan === plan ? run : null;
  return (
    <section className="panel retirement-optimizer" aria-labelledby="retirement-optimizer-heading">
      <header className="panel-header">
        <h2 id="retirement-optimizer-heading">Retirement optimizer</h2>
      </header>
      <form className="retirement-optimizer-form" onSubmit={optimize}>
        <div className="form-grid-3">
          <label>Goal
            <select value={goal} onChange={(event) => changeOption("goal", event.target.value)}>
              {Object.entries(goals).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label>Simulation success target
            <select value={target} onChange={(event) => changeOption("target", Number(event.target.value))}>
              {[80, 90, 95, 99].map((value) => <option key={value} value={value}>{value}%</option>)}
            </select>
          </label>
          {goal === "benefits" && (
            <label>Benefit objective
              <select value={benefitObjective} onChange={(event) => changeOption("benefitObjective", event.target.value)}>
                {Object.entries(benefitObjectives).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          )}
        </div>
        <p className="fine">{goals[goal].description}</p>
        <div className="retirement-optimizer-actions">
          <button type="submit" disabled={currentRun?.loading}>Run optimizer</button>
          {currentRun?.loading && <button type="button" className="secondary" onClick={cancel}>Cancel</button>}
        </div>
      </form>
      {currentRun?.loading && <p className="fine" role="status">Testing options against your current draft. This may take a moment.</p>}
      {currentRun?.error && <p className="error-banner" role="alert">{currentRun.error}</p>}
      {currentRun?.outcome && <OptimizerResults outcome={currentRun.outcome} onInspect={onInspect} />}
    </section>
  );
}
