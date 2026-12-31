import { translate } from "../../i18n.js";
import React from "react";
import { formatShortfallDuration } from "../../utils/formatters";
import { amount, Figures, ProjectionPeriod } from "./RetirementFigures";

export function RetirementScorecard({ result }) {
  const card = result?.scorecard;
  if (!card) return null;
  const shortfall = card.shortfall;
  return (
    <section className="panel retirement-report">
      <h2>{translate("Base plan")} <ProjectionPeriod rows={result.audit_table} /></h2>
      <p>{translate("These totals use each year’s dollars, regardless of the chart setting. Lifetime taxes include OAS recovery and exclude terminal taxes.")}</p>
      <div className="retirement-report-columns">
        <div>
          <h3>{translate("Spending outlook")}</h3>
          <Figures rows={[
            [translate("Projected spending"), card.plan_success === true ? translate("Fully funded")
              : card.shortfall_age != null ? translate("Shortfall at age {age}", { age: card.shortfall_age }) : translate("Not available")],
            [translate("First portfolio depletion"), card.first_depletion_age === null ? translate("None in projection")
              : card.first_depletion_age != null ? translate("Age {age}", { age: card.first_depletion_age }) : translate("Not available")],
            [translate("Average monthly cash after tax"), amount(card.average_monthly_after_tax_income)],
          ]} />
          {shortfall && <p>{shortfall.first_year} · {amount(shortfall.first_amount)} {translate("in today’s dollars")} · {formatShortfallDuration(shortfall)}</p>}
          {card.first_depletion_year != null && <p>{translate("The liquid portfolio reached $0 at the end of {year}.", { year: card.first_depletion_year })}</p>}
        </div>
        <div>
          <h3>{translate("Taxes and estate")}</h3>
          <Figures rows={[
            [translate("Lifetime taxes & clawbacks"), amount(card.total_lifetime_taxes_paid)],
            [translate("Terminal taxes"), amount(card.terminal_tax_bill)],
            [translate("After-tax estate"), amount(card.net_after_tax_estate)],
          ]} />
          {card.estate_liquidity_warning && <p role="alert">{translate("Warning: Liquid Estate Shortfall")}</p>}
          <details>
            <summary>{translate("Lifetime tax breakdown")}</summary>
            <Figures rows={[
              [translate("Federal Tax"), amount(card.total_federal_tax_paid)],
              [translate("Quebec Tax"), amount(card.total_quebec_tax_paid)],
              [translate("OAS Clawback"), amount(card.total_oas_clawback)],
            ]} />
          </details>
        </div>
      </div>
    </section>
  );
}
