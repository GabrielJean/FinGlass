import React from "react";
import { formatMoney } from "../../utils/formatters";
import { ProjectionChart } from "./ProjectionChart";

const yearsLabel = (count) => count === 1 ? "1 year" : `${count} years`;

function HistoricalReplays({ replays }) {
  return (
    <section className="panel" aria-labelledby="retirement-replays-heading">
      <header className="panel-header">
        <h3 id="retirement-replays-heading">Historical market replays</h3>
      </header>
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Historical market replays">
        <table>
          <thead>
            <tr>
              <th scope="col">Market sequence</th>
              <th scope="col">Spending result</th>
              <th scope="col">First spending shortfall</th>
              <th scope="col">First portfolio depletion</th>
              <th scope="col" className="num">Ending liquid balance</th>
            </tr>
          </thead>
          <tbody>
            {replays.map((replay) => (
              <tr key={replay.label}>
                <th scope="row">
                  {replay.source_url ? <a href={replay.source_url} target="_blank" rel="noreferrer">{replay.label}</a> : replay.label}
                  <br /><small>{yearsLabel(replay.years_replayed)} replayed</small>
                </th>
                <td>{replay.success ? "Funded" : "Shortfall"}</td>
                <td>
                  {replay.shortfall ? (
                    <>
                      {replay.shortfall.first_year} · Age {replay.shortfall.first_age}<br />
                      <span className="num">{formatMoney(replay.shortfall.first_amount)}</span> in today’s dollars<br />
                      <small>{yearsLabel(replay.shortfall.first_episode_years)} initially · {yearsLabel(replay.shortfall.years_affected)} total</small>
                    </>
                  ) : "None in projection"}
                </td>
                <td>{replay.first_depletion_year == null
                  ? "None in projection"
                  : `${replay.first_depletion_year} · Age ${replay.first_depletion_age}`}</td>
                <td className="num">{formatMoney(replay.ending_balance)}<br /><small>Future dollars</small></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function RetirementMonteCarlo({
  simulation, cashReserveYears, today, onTodayChange, selectedYear, onSelectedYearChange,
}) {
  const monteCarlo = simulation?.result?.monte_carlo;
  if (!monteCarlo) return null;
  const { total_trials, successful_trials, depleted_trials, shortfall, historical_replays } = monteCarlo;
  return (
    <section className="stack">
      <div className="kpi-grid" style={{ marginBottom: "1rem" }}>
        <div className="kpi-card">
          <span className="kpi-label">Trials that funded spending</span>
          <span
            className="kpi-val"
            style={{ fontSize: "2rem" }}
          >
            {monteCarlo.probability_of_success}%
          </span>
          <span className="kpi-sub">
            {successful_trials.toLocaleString()} of {total_trials.toLocaleString()} trials funded their allowed spending target within $1 in today’s dollars every year.
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Trials with portfolio depletion</span>
          <span className="kpi-val">{depleted_trials?.toLocaleString() ?? "—"}</span>
          <span className="kpi-sub">The liquid portfolio reached $0 at the end of a year in these trials.</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Typical first spending shortfall</span>
          {shortfall ? (
            <>
              <span className="kpi-val">{shortfall.first_year} · Age {shortfall.first_age}</span>
              <span className="kpi-sub">{formatMoney(shortfall.first_amount)} in today’s dollars in the first year</span>
              <span className="kpi-sub">
                Median among trials with a shortfall · {yearsLabel(shortfall.first_episode_years)} initially · {yearsLabel(shortfall.years_affected)} total
              </span>
            </>
          ) : <span className="kpi-val">None</span>}
        </div>
      </div>

      {monteCarlo.years?.length > 0 && (
        <section className="panel" aria-label="Simulated liquid portfolio">
          <ProjectionChart simulation={simulation} initialMode="risk" today={today} onTodayChange={onTodayChange}
            selectedYear={selectedYear} onSelectedYearChange={onSelectedYearChange} />
        </section>
      )}
      {historical_replays?.length > 0 && <HistoricalReplays replays={historical_replays} />}
      {cashReserveYears > 0 && historical_replays?.length > 0 && (
        <div className="kpi-card">
          <span className="kpi-label">Financial crisis replay with a {yearsLabel(cashReserveYears)} cash reserve target</span>
          <span className="kpi-val">{formatMoney(monteCarlo.cash_wedge_ending_balance)}</span>
          <span className="kpi-sub">Ending liquid balance in future dollars. The reserve is capped at 15% of starting liquid investments.</span>
        </div>
      )}
    </section>
  );
}
