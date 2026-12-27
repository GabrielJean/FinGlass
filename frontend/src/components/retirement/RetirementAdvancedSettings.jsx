import React from "react";
import { Plus, Trash2 } from "lucide-react";

const FINANCIAL_GROUPS = [
  ["Economy and investments", [
    ["macro", "general_inflation", "Inflation", "%"],
    ["macro", "real_estate_appreciation", "Yearly growth in property value", "%"],
    ["allocation", "cash", "Cash allocation", "%"],
    ["allocation", "fixed_income", "Bonds and fixed income allocation", "%"],
    ["allocation", "canadian_equities", "Canadian stocks allocation", "%"],
    ["allocation", "us_equities", "US stocks allocation", "%"],
    ["allocation", "intl_equities", "International stocks allocation", "%"],
    ["allocation", "mer", "Annual investment fee (MER)", "%"],
  ]],
  ["Registered accounts, property, and insurance", [
    ["accounts", "lif", "Life income fund balance", "$"],
    ["accounts", "tfsa_room", "Unused TFSA contribution room", "$"],
    ["accounts", "spouse_lif", "Partner’s life income fund balance", "$"],
    ["accounts", "spouse_tfsa_room", "Partner’s unused TFSA contribution room", "$"],
    ["accounts", "mortgage_rate", "Mortgage interest rate", "%"],
    ["accounts", "annual_mortgage_payment", "Annual mortgage payment", "$"],
    ["accounts", "secondary_property_value", "Second property value", "$"],
    ["accounts", "secondary_property_acb", "Second property adjusted cost base", "$"],
    ["accounts", "term_life_coverage", "Term life insurance coverage", "$"],
    ["accounts", "term_life_expiry_age", "Age when term insurance ends", "year"],
    ["accounts", "permanent_life_coverage", "Permanent life insurance coverage", "$"],
  ]],
  ["Tax and market scenarios", [
    ["spending", "rpa_care_portion_pct", "Care portion of private seniors’ residence rent", "%"],
    ["strategy", "capital_gains_inclusion_rate", "Capital gains inclusion assumption", "%"],
    ["strategy", "stress_first_death_age", "First death age for survivor scenario", "optional"],
    ["strategy", "cash_wedge_years", "Cash reserve in years of spending", "year"],
  ]],
];

function NumberField({ label, value, kind, onChange }) {
  const percent = kind === "%";
  const display = percent && value != null ? Math.round(value * 1000000) / 10000 : value;
  return (
    <label>
      {label}{kind === "$" ? " ($)" : percent ? " (%)" : ""}
      <input type="number" inputMode={kind === "year" || kind === "optional" ? "numeric" : "decimal"}
        step={percent ? "0.0001" : kind === "$" ? "0.01" : "1"}
        value={display ?? ""} placeholder={kind === "optional" ? "Leave blank if not applicable" : undefined}
        onChange={(event) => onChange(
          event.target.value === "" && kind === "optional" ? null : Number(event.target.value) / (percent ? 100 : 1),
        )}
      />
    </label>
  );
}

export function RetirementAdvancedSettings({ plan, onChange }) {
  const events = plan.lumpy_events ?? [];
  const hasPartner = plan.household.marital_status === "COUPLE" && Boolean(plan.household.spouse);
  const change = (section, field, value) => onChange({ ...plan, [section]: { ...plan[section], [field]: value } });
  const changeProfile = (person, field, value) => change("household", person, { ...plan.household[person], [field]: value });
  const changeEvent = (index, field, value) => onChange({
    ...plan,
    lumpy_events: events.map((item, i) => i === index ? { ...item, [field]: value } : item),
  });
  const allocationTotal = ["cash", "fixed_income", "canadian_equities", "us_equities", "intl_equities"]
    .reduce((total, name) => total + (plan.allocation[name] || 0), 0) * 100;

  return (
    <>
      <details className="panel retirement-detail">
        <summary>Employment, pensions, and benefits</summary>
        <div className="retirement-fields">
          {["primary", ...(hasPartner ? ["spouse"] : [])].map((person) => (
            <React.Fragment key={person}>
              <NumberField label={person === "primary" ? "Your gross yearly pay" : "Partner’s gross yearly pay"} kind="$"
                value={plan.household[person].earned_income_current} onChange={(value) => changeProfile(person, "earned_income_current", value)} />
              <NumberField label={person === "primary" ? "Your years living in Canada" : "Partner’s years living in Canada"} kind="year"
                value={plan.household[person].years_in_canada} onChange={(value) => changeProfile(person, "years_in_canada", value)} />
            </React.Fragment>
          ))}
          <label>
            <input type="checkbox" checked={plan.household.is_autonomous_senior ?? true}
              onChange={(event) => change("household", "is_autonomous_senior", event.target.checked)} />
            Model independent living for home-support estimates
          </label>
          <label>
            <input type="checkbox" checked={plan.strategy.enable_pension_splitting}
              onChange={(event) => change("strategy", "enable_pension_splitting", event.target.checked)} />
            Compare eligible pension income splitting
          </label>
        </div>
      </details>
      {FINANCIAL_GROUPS.map(([title, fields]) => (
        <details className="panel retirement-detail" key={title}>
          <summary>{title}</summary>
          {title === "Economy and investments" && (
            <p className={Math.abs(allocationTotal - 100) > 0.01 ? "notice" : undefined}>
              Investment allocation totals {allocationTotal.toFixed(1)}%. Aim for 100%.
            </p>
          )}
          <div className="retirement-fields">
            {fields.filter(([, field]) => hasPartner || !field.startsWith("spouse_")).map(([section, field, label, kind]) => (
              <NumberField key={field} label={label} kind={kind} value={plan[section][field]} onChange={(value) => change(section, field, value)} />
            ))}
          </div>
        </details>
      ))}
      <details className="panel retirement-detail">
        <summary>One-time and recurring expenses or income</summary>
        <p>Include a major purchase, a gift, or money you expect to receive at a specific age.</p>
        <div className="stack">
          {events.map((event, index) => (
            <fieldset className="retirement-event" key={event.id || index}>
              <legend>{event.label || "Planned event"}</legend>
              <div className="retirement-fields">
                <label>Description<input value={event.label} onChange={(e) => changeEvent(index, "label", e.target.value)} /></label>
                <label>Type
                  <select value={event.type} onChange={(e) => changeEvent(index, "type", e.target.value)}>
                    <option value="OUTFLOW_EXPENSE">Expense</option><option value="OUTFLOW_GIFT">Gift</option>
                    <option value="INFLOW_TAX_FREE">Tax-free income</option><option value="INFLOW_TAXABLE">Taxable income</option>
                  </select>
                </label>
                <NumberField label="Amount" value={event.amount} kind="$" onChange={(value) => changeEvent(index, "amount", value)} />
                <label>Frequency
                  <select value={event.recurrence} onChange={(e) => changeEvent(index, "recurrence", e.target.value)}>
                    <option value="ONE_TIME">Once</option><option value="RECURRING_INTERVAL">Repeating</option>
                  </select>
                </label>
                {event.recurrence === "RECURRING_INTERVAL" ? (
                  <>
                    <NumberField label="Start age" value={event.start_age} kind="optional" onChange={(value) => changeEvent(index, "start_age", value)} />
                    <NumberField label="End age" value={event.end_age} kind="optional" onChange={(value) => changeEvent(index, "end_age", value)} />
                    <NumberField label="Repeat every N years" value={event.interval_years} kind="optional" onChange={(value) => changeEvent(index, "interval_years", value)} />
                  </>
                ) : (
                  <NumberField label="Age when it happens" value={event.target_age} kind="optional" onChange={(value) => changeEvent(index, "target_age", value)} />
                )}
              </div>
              <button type="button" className="secondary" onClick={() => onChange({ ...plan, lumpy_events: events.filter((_, i) => i !== index) })}>
                <Trash2 size={14} aria-hidden="true" /> Remove event
              </button>
            </fieldset>
          ))}
          <button type="button" className="secondary retirement-add-event" onClick={() => onChange({
            ...plan, lumpy_events: [...events, {
              id: crypto.randomUUID(), label: "Expense", type: "OUTFLOW_EXPENSE", amount: 0, recurrence: "ONE_TIME",
              target_age: plan.household.primary.retirement_age,
            }],
          })}>
            <Plus size={16} aria-hidden="true" /> Add an event
          </button>
        </div>
      </details>
    </>
  );
}
