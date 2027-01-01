import { SortHeader, useTableSort } from "../components/TableSort";
import { numeric } from "../utils/tableSort.js";
import React from "react";
import { ArrowUpRight, ChevronDown, Layers } from "lucide-react";
import { locale, translate } from "../i18n.js";
import { formatDate, formatMoney, formatPercent } from "../utils/formatters";
import { describeExcludedPositions } from "../utils/holdingValuation";
import { PortfolioSparkline } from "./charts/PortfolioSparkline";
import { EmptyState } from "./EmptyState";
import { ImportButton } from "./ImportButton";

const money = value => Number.isFinite(value) ? formatMoney(value) : translate("Unavailable");

export function hasValuedPositions(summary) {
  return summary?.positions > (summary?.positions_without_cad_value ?? 0)
    && Number.isFinite(summary.market_value);
}

function Accounts({ accounts, onOpen, positionCount }) {
  const sort = useTableSort();
  if (!accounts?.length) return <div className="portfolio-scope">{positionCount}</div>;
  return (
    <details className="overview-accounts">
      <summary>
        <ChevronDown size={16} aria-hidden="true" />
        {accounts.length === 1 ? translate("1 account") : translate("{count} accounts", { count: accounts.length.toLocaleString(locale) })}
        <span>{positionCount}</span>
      </summary>
      <div className="table-wrap table-scroll">
        <table>
          <thead>
            <tr>
              <SortHeader sort={sort} column={0}>{translate("Account")}</SortHeader>
              <SortHeader sort={sort} column={1}>{translate("Type")}</SortHeader>
              <SortHeader sort={sort} column={2} className="num">{translate("Positions")}</SortHeader>
              <SortHeader sort={sort} column={3} className="num">{translate("Market value (CAD)")}</SortHeader>
            </tr>
          </thead>
          <tbody>
            {sort.ordered(accounts, [
              a => a.account_name, a => translate(a.account_type) || translate("Standard"), numeric("positions"),
              a => hasValuedPositions(a) ? Number(a.market_value) : null,
            ]).map((account, index) => (
              <tr key={index}>
                <td>
                  <strong>{account.account_name}</strong>
                  {account.positions_without_cad_value > 0 && (
                    <div className="fine">{describeExcludedPositions(account.positions_without_cad_value)}</div>
                  )}
                </td>
                <td>{translate(account.account_type) || translate("Standard")}</td>
                <td className="num">{account.positions.toLocaleString(locale)}</td>
                <td className="num">{hasValuedPositions(account) ? money(account.market_value) : translate("Unavailable")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="link" onClick={onOpen}>{translate("Manage Accounts →")}</button>
    </details>
  );
}

export function PortfolioMetrics({ summary, as_of, label = translate("Portfolio Value (CAD)"), children }) {
  const valued = hasValuedPositions(summary);
  const excluded = summary.positions_without_cad_value ?? 0;
  const book = summary.book_value_cad;
  const gain = summary.unrealized_return;
  const comparable = Number.isFinite(book) && Number.isFinite(gain);
  const gainLabel = !comparable || gain === 0 ? translate("Unrealized gain or loss")
    : gain > 0 ? translate("Unrealized gain") : translate("Unrealized loss");
  return (
    <div className="overview-portfolio-metrics">
      <div className="overview-portfolio-total">
        <h2 id="portfolio-value">{valued && excluded ? translate("Portfolio subtotal (CAD)") : label}</h2>
        <strong className="kpi-val">{valued ? money(summary.market_value) : translate("Unavailable")}</strong>
        {as_of && <time dateTime={as_of}>{translate("Holdings snapshot · {date}", { date: formatDate(as_of) })}</time>}
        {excluded > 0 && <p className="overview-exclusion">{describeExcludedPositions(excluded)}</p>}
        {children}
      </div>
      {valued && (
        <dl className="portfolio-comparison">
          <div><dt>{translate("Book Value")}</dt><dd>{money(book)}</dd></div>
          <div>
            <dt>{gainLabel}</dt>
            <dd className={comparable && gain !== 0 ? (gain > 0 ? "text-positive" : "text-negative") : ""}>
              {comparable ? money(gain) : translate("Unavailable")}
            </dd>
          </div>
          <div className="portfolio-basis">
            <dt>{translate("Relative to book value")}</dt>
            <dd>{comparable && book > 0 ? formatPercent(gain / book * 100) : translate("Unavailable")}</dd>
            {comparable && book <= 0 && <dd className="portfolio-note">
              {translate("A positive book value is needed to calculate this percentage.")}
            </dd>}
          </div>
        </dl>
      )}
    </div>
  );
}

export function PortfolioSummary({ dashboard, chartTheme, onOpen, onImport, onRetry }) {
  if (!dashboard?.summary) {
    return (
      <div className="overview-message" role="alert">
        {translate("Couldn’t load your holdings.")}
        <button type="button" className="secondary" onClick={onRetry}>{translate("Try again")}</button>
      </div>
    );
  }
  const { summary, as_of, accounts, portfolio_history } = dashboard;
  if (summary.positions === 0) {
    return (
      <section className="panel">
        <EmptyState icon={Layers}>
          <h2>{translate("Add your first position")}</h2>
          <p>{translate("Your holdings will show up here once you add a position.")}</p>
          <div className="page-actions">
            <button type="button" onClick={onOpen}>{translate("Set up holdings")}</button>
            <ImportButton onClick={onImport} />
          </div>
        </EmptyState>
      </section>
    );
  }
  const valued = hasValuedPositions(summary);
  const excluded = summary.positions_without_cad_value ?? 0;
  const positionCount = summary.positions === 1 ? translate("1 position")
    : translate("{count} positions", { count: summary.positions.toLocaleString(locale) });

  return (
    <section className="portfolio-summary" aria-labelledby="portfolio-value">
      <PortfolioMetrics summary={summary} as_of={as_of}>
        <button type="button" className="link" onClick={onOpen}>
          {excluded ? translate("Review holdings") : translate("View holdings")}
          <ArrowUpRight size={15} aria-hidden="true" />
        </button>
      </PortfolioMetrics>
      {valued && <PortfolioSparkline history={portfolio_history ?? []} chartTheme={chartTheme} />}
      <Accounts accounts={accounts} onOpen={onOpen} positionCount={positionCount} />
    </section>
  );
}
