import { SortHeader, useTableSort } from "../TableSort";
import { locale, translate } from "../../i18n.js";
import React from "react";
import { formatShortfallDuration, formatYears } from "../../utils/formatters";
import { amount, ProjectionPeriod, percentage } from "./RetirementFigures";
import { ProjectionChart } from "./ProjectionChart";

function HistoricalReplays({ replays }) {
  const sort = useTableSort();
  return (
    <section className="panel" aria-labelledby="retirement-replays-heading">
      <header className="panel-header">
        <h3 id="retirement-replays-heading">{translate("Historical market replays")}</h3>
      </header>
      <div className="table-wrap table-scroll" tabIndex={0} role="region" aria-label={translate("Historical market replays")}>
        <table>
          <thead>
            <tr>
              <SortHeader sort={sort} column={0}>{translate("Market sequence")}</SortHeader>
              <SortHeader sort={sort} column={1}>{translate("Spending result")}</SortHeader>
              <SortHeader sort={sort} column={2}>{translate("First spending shortfall")}</SortHeader>
              <SortHeader sort={sort} column={3}>{translate("First portfolio depletion")}</SortHeader>
              <SortHeader sort={sort} column={4} className="num">{translate("Ending liquid balance")}</SortHeader>
            </tr>
          </thead>
          <tbody>
            {sort.ordered(replays, [row => translate(row.label), row => row.success, row => row.shortfall?.first_year, row => row.first_depletion_year, row => row.ending_balance]).map((replay) => (
              <tr key={replay.label}>
                <th scope="row">
                  {replay.source_url ? <a href={replay.source_url} target="_blank" rel="noreferrer">{translate(replay.label)}</a> : translate(replay.label)}
                  <br /><small>{translate("{duration} replayed", { duration: formatYears(replay.years_replayed) })}</small>
                </th>
                <td>{replay.success ? translate("Funded") : translate("Shortfall")}</td>
                <td>
                  {replay.shortfall ? (
                    <>
                      {replay.shortfall.first_year} {translate("· Age")} {replay.shortfall.first_age}<br />
                      <span className="num">{amount(replay.shortfall.first_amount)}</span> {translate("in today’s dollars")}<br />
                      <small>{formatShortfallDuration(replay.shortfall)}</small>
                    </>
                  ) : translate("None in projection")}
                </td>
                <td>{replay.first_depletion_year == null
                  ? translate("None in projection")
                  : `${replay.first_depletion_year} · ${translate("Age")} ${replay.first_depletion_age}`}</td>
                <td className="num">{amount(replay.ending_balance)}<br /><small>{translate("Future dollars")}</small></td>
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
  if (!monteCarlo) return <p role="status">{translate("Market risk results are currently unavailable.")}</p>;
  const { total_trials, successful_trials, depleted_trials, shortfall, historical_replays } = monteCarlo;
  return (
    <section className="stack">
      <section className="panel retirement-report">
        <h2>{translate("Market scenarios")} <ProjectionPeriod rows={simulation.result.audit_table} /></h2>
        <div className="retirement-report-columns market-results">
          <div>
            <h3>{translate("Trials that funded spending")}</h3>
            <strong>{percentage(monteCarlo.probability_of_success)}</strong>
            {successful_trials != null && total_trials != null && <p>
              {translate("{successful} of {total} trials funded their allowed spending target within $1 in today’s dollars every year.", {
                successful: successful_trials.toLocaleString(locale),
                total: total_trials.toLocaleString(locale),
              })}
            </p>}
          </div>
          <div>
            <h3>{translate("Trials with portfolio depletion")}</h3>
            <strong>{depleted_trials?.toLocaleString(locale) ?? translate("Not available")}</strong>
            <p>{translate("The liquid portfolio reached $0 at the end of a year in these trials.")}</p>
          </div>
          <div>
            <h3>{translate("Typical first spending shortfall")}</h3>
            {shortfall ? (
              <>
                <strong>{shortfall.first_year} {translate("· Age")} {shortfall.first_age}</strong>
                <p>{amount(shortfall.first_amount)} {translate("in today’s dollars in the first year")}</p>
                <p>{translate("Median among trials with a shortfall ·")} {formatShortfallDuration(shortfall)}</p>
              </>
            ) : <strong>{shortfall === null ? translate("None") : translate("Not available")}</strong>}
          </div>
        </div>
      </section>

      {monteCarlo.years?.length > 0 && (
        <section className="panel" aria-label={translate("Simulated liquid portfolio")}>
          <ProjectionChart simulation={simulation} initialMode="risk" today={today} onTodayChange={onTodayChange}
            selectedYear={selectedYear} onSelectedYearChange={onSelectedYearChange} />
        </section>
      )}
      {historical_replays?.length > 0 && <HistoricalReplays replays={historical_replays} />}
      {cashReserveYears > 0 && historical_replays?.length > 0 && (
        <div className="kpi-card">
          <span className="kpi-label">{translate("Financial crisis replay with a {duration} cash reserve target", { duration: formatYears(cashReserveYears) })}</span>
          <span className="kpi-val">{amount(monteCarlo.cash_wedge_ending_balance)}</span>
          <span className="kpi-sub">{translate("Ending liquid balance in future dollars. The reserve is capped at 15% of starting liquid investments.")}</span>
        </div>
      )}
    </section>
  );
}
