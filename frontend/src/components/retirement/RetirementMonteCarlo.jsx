import { locale, translate } from "../../i18n.js";
import React from "react";
import { formatMoney, formatShortfallDuration, formatYears } from "../../utils/formatters";
import { ProjectionChart } from "./ProjectionChart";

function HistoricalReplays({ replays }) {
  return (
    <section className="panel" aria-labelledby="retirement-replays-heading">
      <header className="panel-header">
        <h3 id="retirement-replays-heading">{translate("Historical market replays")}</h3>
      </header>
      <div className="table-wrap" tabIndex={0} role="region" aria-label={translate("Historical market replays")}>
        <table>
          <thead>
            <tr>
              <th scope="col">{translate("Market sequence")}</th>
              <th scope="col">{translate("Spending result")}</th>
              <th scope="col">{translate("First spending shortfall")}</th>
              <th scope="col">{translate("First portfolio depletion")}</th>
              <th scope="col" className="num">{translate("Ending liquid balance")}</th>
            </tr>
          </thead>
          <tbody>
            {replays.map((replay) => (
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
                      <span className="num">{formatMoney(replay.shortfall.first_amount)}</span> {translate("in today’s dollars")}<br />
                      <small>{formatShortfallDuration(replay.shortfall)}</small>
                    </>
                  ) : translate("None in projection")}
                </td>
                <td>{replay.first_depletion_year == null
                  ? translate("None in projection")
                  : `${replay.first_depletion_year} · ${translate("Age")} ${replay.first_depletion_age}`}</td>
                <td className="num">{formatMoney(replay.ending_balance)}<br /><small>{translate("Future dollars")}</small></td>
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
          <span className="kpi-label">{translate("Trials that funded spending")}</span>
          <span
            className="kpi-val"
            style={{ fontSize: "2rem" }}
          >
            {Number(monteCarlo.probability_of_success).toLocaleString(locale)}{locale === "fr-CA" ? " %" : "%"}
          </span>
          <span className="kpi-sub">
            {translate("{successful} of {total} trials funded their allowed spending target within $1 in today’s dollars every year.", {
              successful: successful_trials.toLocaleString(locale),
              total: total_trials.toLocaleString(locale),
            })}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">{translate("Trials with portfolio depletion")}</span>
          <span className="kpi-val">{depleted_trials?.toLocaleString(locale) ?? "—"}</span>
          <span className="kpi-sub">{translate("The liquid portfolio reached $0 at the end of a year in these trials.")}</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">{translate("Typical first spending shortfall")}</span>
          {shortfall ? (
            <>
              <span className="kpi-val">{shortfall.first_year} {translate("· Age")} {shortfall.first_age}</span>
              <span className="kpi-sub">{formatMoney(shortfall.first_amount)} {translate("in today’s dollars in the first year")}</span>
              <span className="kpi-sub">
                {translate("Median among trials with a shortfall ·")} {formatShortfallDuration(shortfall)}
              </span>
            </>
          ) : <span className="kpi-val">{translate("None")}</span>}
        </div>
      </div>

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
          <span className="kpi-val">{formatMoney(monteCarlo.cash_wedge_ending_balance)}</span>
          <span className="kpi-sub">{translate("Ending liquid balance in future dollars. The reserve is capped at 15% of starting liquid investments.")}</span>
        </div>
      )}
    </section>
  );
}
