import React from "react";
import { translate } from "../i18n.js";
import { formatMoney } from "../utils/formatters";
import { getFhsaSummaryDisplay } from "../utils/fhsaDisplay";

function money(value) {
  return Number.isFinite(value) ? formatMoney(value) : translate("Not available");
}

function Figures({ rows }) {
  return <dl>
    {rows.map(([label, value]) => (
      <div key={label}><dt>{label}</dt><dd>{money(value)}</dd></div>
    ))}
  </dl>;
}

function Summary({ year, label, amount, status, figures, details, children }) {
  return (
    <section className="registered-summary">
      <div className="registered-headline">
        <div className="registered-primary">
          <h2>{year && <span>{year} · </span>}{label}</h2>
          {Number.isFinite(amount)
            ? <strong className="registered-amount" style={{ "--characters": money(amount).length }}>{money(amount)}</strong>
            : <strong className="registered-missing">{translate("Not available")}</strong>}
          {status && <span className="registered-status">{status}</span>}
        </div>
        <Figures rows={figures} />
      </div>
      {children}
      <details>
        <summary>{translate("Calculation breakdown")}</summary>
        <Figures rows={details} />
      </details>
    </section>
  );
}

function openingFigures(s, label, confirmed = true) {
  return [
    [s.opening_balance_base_year ? translate("{label} in {year}", { label, year: s.opening_balance_base_year }) : label, confirmed ? s.opening_balance : null],
    [translate("Annual limits included"), s.total_annual_room],
    ...(s.available_annual_limits ?? []).map(limit => [limit.year, limit.annual_limit]),
  ];
}

export function TfsaSummary({ summary: s }) {
  const configured = (s.configured ?? s.opening_balance_configured) !== false;
  const confirmed = configured && s.opening_balance_confirmed === true;
  return (
    <Summary year={s.current_year} label={translate("Contribution room remaining")}
      amount={configured ? s.total_remaining ?? s.current_year_room : null}
      status={confirmed ? translate("Opening room confirmed") : configured && translate("Estimate")}
      figures={[
        [translate("Withdrawals added back"), s.room_withdrawals_eligible],
        [translate("Withdrawals pending until next year"), s.room_withdrawals_pending],
      ]}
      details={[
        ...openingFigures(s, translate("Opening contribution room"), confirmed),
        [translate("Deposits counted against room"), s.room_deposits],
        [translate("Total Deposits"), s.total_deposits],
        [translate("Total Withdrawals"), s.total_withdrawals],
      ]}>
      {!confirmed && <p>{s.base_year_annual_room_included && s.opening_balance_base_year
        ? translate("The estimate includes annual limits from {year} onward. Earlier unused room is missing. Confirm your opening room with CRA records.", { year: s.opening_balance_base_year })
        : translate("Set your January 1 TFSA contribution room to check your remaining room and any excess.")}</p>}
      {configured && s.over_contribution_amount > 0 && <p role="alert">{confirmed
        ? translate("Excess contributions of {amount}", { amount: money(s.over_contribution_amount) })
        : translate("Possible excess contributions of {amount}", { amount: money(s.over_contribution_amount) })}</p>}
    </Summary>
  );
}

export function RrspSummary({ summary: s, configured }) {
  return (
    <Summary year={s.current_year} label={translate("Deduction limit remaining")}
      amount={configured ? s.deduction_limit_remaining ?? s.total_remaining ?? s.current_year_room : null}
      figures={[
        [translate("Unused Contributions"), s.total_unused_contributions ?? s.unused_contributions],
        // The service includes unused deduction room in cushion_remaining.
        [translate("Room before taxable excess"), configured ? s.cushion_remaining : null],
      ]}
      details={configured ? [
        ...openingFigures(s, translate("Opening deduction limit")),
        [translate("Total deduction limit"), s.total_available_room],
        [translate("Contributions counted against the limit"), s.room_used],
        [translate("Overcontribution cushion"), s.overcontribution_cushion],
        [translate("Cushion used"), s.cushion_used_amount],
        [translate("Total Deposits"), s.total_deposits],
      ] : [[translate("Total Deposits"), s.total_deposits]]}>
      {!configured && <p>{translate("Your baseline RRSP deduction limit has not been set. Provide your available room from your CRA Notice of Assessment.")}</p>}
      {configured && s.cra_over_contribution_amount > 0 && <p role="alert">
        {translate("Contributions exceed the deduction limit by {amount}.", { amount: money(s.cra_over_contribution_amount) })}
        {s.taxable_excess_amount > 0 && <> {translate("Taxable excess is {amount}.", { amount: money(s.taxable_excess_amount) })}</>}
      </p>}
    </Summary>
  );
}

export function FhsaSummary({ summary: s, configured }) {
  const room = getFhsaSummaryDisplay(configured ? s : null);
  return (
    <Summary year={s.current_year} label={translate("Regular participation room remaining")}
      amount={room.regularRoomRemaining}
      status={s.room_calculation_uncertain ? translate("Reconciliation needed") : room.regularRoomRemaining != null && translate("Estimate")}
      figures={[
        [translate("Re-participation room remaining"), room.reParticipationRoomRemaining],
        [translate("Lifetime contribution room remaining"), room.lifetimeRemaining],
      ]}
      details={[
        [translate("Regular contributions"), room.regularContributions],
        [translate("Re-participation contributions"), room.reParticipationContributions],
        [translate("Excess contributions"), room.excess],
      ]}>
      {!configured && <p>{translate("FHSA settings are incomplete. Enter your first opening year and review your complete transaction history against CRA and institution records.")}</p>}
      {s.room_calculation_warning && <p role="status">{translate(s.room_calculation_warning)}</p>}
      {room.excess > 0 && <p role="alert">{translate("Excess contributions of {amount}", { amount: money(room.excess) })}</p>}
    </Summary>
  );
}
