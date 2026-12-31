import { translate } from "../../i18n.js";
import React, { useRef, useState } from "react";
import { amount, ProjectionPeriod } from "./RetirementFigures";

const groups = [
  [translate("Income"), [
    ["employment_income", translate("Employment")],
    ["qpp", translate("QPP Pension")],
    ["oas_gis", translate("OAS & GIS")],
    ["db_pension", translate("DB Pension")],
  ]],
  [translate("Withdrawals"), [
    ["registered_withdrawals", translate("RRSP / RRIF / LIF")],
    ["non_reg_withdrawals", translate("Non-registered withdrawals")],
    ["tfsa_withdrawals", translate("TFSA withdrawals")],
  ]],
  [translate("Taxes"), [
    ["federal_tax", translate("Federal Tax")],
    ["quebec_tax", translate("Quebec Tax")],
    ["oas_clawback", translate("OAS Clawback")],
    ["home_support_credit", translate("Home Support")],
    ["total_tax_and_clawback", translate("Total taxes & clawbacks")],
  ]],
  [translate("Spending"), [
    ["target_spending", translate("Spending target")],
    ["actual_after_tax_cash", translate("Cash after tax")],
    ["cash_gap", translate("Target minus cash")],
  ]],
  [translate("Year-end balances"), [
    ["rrsp_balance", translate("RRSP End")],
    ["tfsa_balance", translate("TFSA End")],
    ["non_reg_mv", translate("Non-Reg MV")],
    ["non_reg_acb", translate("Non-registered adjusted cost base")],
    ["real_estate_net", translate("Net real estate value")],
    ["total_net_worth", translate("Total Net Worth")],
  ]],
];

export function RetirementAudit({ auditTable, selectedYear }) {
  const table = useRef(null);
  const [group, setGroup] = useState("");
  const columns = groups.flatMap(([name, fields]) => !group || name === group ? fields : []);
  const hasPartner = auditTable.some(row => row.age_spouse != null);
  return (
    <section className="panel retirement-audit">
      <header className="retirement-section-heading">
        <div>
          <h2 id="audit-heading">{translate("Base plan")} <ProjectionPeriod rows={auditTable} /></h2>
          <p>{translate("Annual amounts in CAD, in each year’s dollars. The CSV includes all years and columns.")}</p>
        </div>
        <label>{translate("Show columns")}
          <select value={group} onChange={event => {
              setGroup(event.target.value);
              if (table.current) table.current.scrollLeft = 0;
            }}>
            <option value="">{translate("All columns")}</option>
            {groups.map(([name]) => <option key={name}>{name}</option>)}
          </select>
        </label>
      </header>
      {auditTable.length ? (
        <div ref={table} className="table-wrap table-scroll" tabIndex={0} role="region" aria-labelledby="audit-heading">
          <table>
            <thead>
              <tr>
                <th scope="col">{translate("Year")}</th>
                <th scope="col" className="num">{translate("Your age")}</th>
                {hasPartner && <th scope="col" className="num">{translate("Partner’s age")}</th>}
                {columns.map(([key, label]) => <th scope="col" key={key} className="num">{label}</th>)}
              </tr>
            </thead>
            <tbody>
              {auditTable.map(row => (
                <tr key={row.year} aria-current={row.year === selectedYear ? "true" : undefined}>
                  <th scope="row">{row.year}</th>
                  <td className="num">{row.age_primary ?? "—"}</td>
                  {hasPartner && <td className="num">{row.age_spouse ?? "—"}</td>}
                  {columns.map(([key]) => <td className="num" key={key}>{amount(row[key])}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p role="status">{translate("Recalculate to see your projection.")}</p>}
    </section>
  );
}
