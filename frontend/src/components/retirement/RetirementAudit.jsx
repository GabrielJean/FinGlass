import { translate } from "../../i18n.js";
import React from "react";
import { Download } from "lucide-react";
import { formatMoney } from "../../utils/formatters";

export function RetirementAudit({ auditTable, onExport, canExport }) {
  return (
    <section className="panel">
      <div className="panel-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <h3>{translate("Year-by-Year Statutory Audit Spreadsheet")}</h3>
          <p className="fine">{translate("Detailed annual breakdown of income, registered withdrawals, CRA & Revenu Québec tax lines, and balances.")}</p>
        </div>
        <button type="button" className="secondary" onClick={onExport} disabled={!canExport} title={translate("Export the last calculated plan")}>
          <Download size={15} /> {translate("Export CSV")}
        </button>
      </div>

      <div style={{ overflowX: "auto", maxHeight: "580px", marginTop: "1rem" }}>
        <table className="data-table" style={{ fontSize: "0.83rem", minWidth: "1200px" }}>
          <thead>
            <tr>
              <th>{translate("Year")}</th>
              <th>{translate("Age")}</th>
              <th>{translate("Employment")}</th>
              <th>{translate("QPP Pension")}</th>
              <th>{translate("OAS & GIS")}</th>
              <th>{translate("DB Pension")}</th>
              <th>{translate("RRSP/RRIF W/D")}</th>
              <th>{translate("Non-Reg W/D")}</th>
              <th>{translate("TFSA W/D")}</th>
              <th>{translate("Federal Tax")}</th>
              <th>{translate("Quebec Tax")}</th>
              <th>{translate("OAS Clawback")}</th>
              <th>{translate("Home Support")}</th>
              <th>{translate("Target Spend")}</th>
              <th>{translate("Net Cash")}</th>
              <th>{translate("RRSP End")}</th>
              <th>{translate("TFSA End")}</th>
              <th>{translate("Non-Reg MV")}</th>
              <th>{translate("Total Net Worth")}</th>
            </tr>
          </thead>
          <tbody>
            {auditTable.map((r) => (
              <tr key={r.year}>
                <td><strong>{r.year}</strong></td>
                <td>{r.age_primary} {r.age_spouse ? `(${r.age_spouse})` : ""}</td>
                <td>{formatMoney(r.employment_income)}</td>
                <td>{formatMoney(r.qpp)}</td>
                <td>{formatMoney(r.oas_gis)}</td>
                <td>{formatMoney(r.db_pension)}</td>
                <td style={{ color: "var(--accent-secondary)" }}>{formatMoney(r.registered_withdrawals)}</td>
                <td style={{ color: "var(--warning-text)" }}>{formatMoney(r.non_reg_withdrawals)}</td>
                <td style={{ color: "var(--rose)" }}>{formatMoney(r.tfsa_withdrawals)}</td>
                <td>{formatMoney(r.federal_tax)}</td>
                <td>{formatMoney(r.quebec_tax)}</td>
                <td style={{ color: r.oas_clawback > 0 ? "var(--negative)" : "inherit" }}>
                  {formatMoney(r.oas_clawback)}
                </td>
                <td style={{ color: r.home_support_credit > 0 ? "var(--positive)" : "inherit" }}>
                  {formatMoney(r.home_support_credit)}
                </td>
                <td>{formatMoney(r.target_spending)}</td>
                <td style={{ fontWeight: "600", color: "var(--accent)" }}>{formatMoney(r.actual_after_tax_cash)}</td>
                <td>{formatMoney(r.rrsp_balance)}</td>
                <td>{formatMoney(r.tfsa_balance)}</td>
                <td>{formatMoney(r.non_reg_mv)}</td>
                <td style={{ fontWeight: "700" }}>{formatMoney(r.total_net_worth)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
