import { formatFixed, translate } from "../../i18n.js";
import React from "react";
import { Plus, Trash2 } from "lucide-react";

const ALLOCATION_FIELDS = [
  ["cash", translate("Cash allocation")],
  ["fixed_income", translate("Bonds and fixed income allocation")],
  ["canadian_equities", translate("Canadian stocks allocation")],
  ["us_equities", translate("US stocks allocation")],
  ["intl_equities", translate("International stocks allocation")],
  ["mer", translate("Annual investment fee (MER)")],
];

const ALLOCATION_ACCOUNTS = [
  ["rrsp", translate("RRSP / RRIF")],
  ["lif", translate("Life income fund")],
  ["tfsa", translate("TFSA")],
  ["spouse_rrsp", translate("Partner’s RRSP / RRIF")],
  ["spouse_lif", translate("Partner’s life income fund")],
  ["spouse_tfsa", translate("Partner’s TFSA")],
  ["non_reg", translate("Non-registered investments")],
];

const FINANCIAL_GROUPS = [
  [translate("Economy and investments"), [
    ["macro", "general_inflation", translate("Inflation"), "%", -99.9999, 100],
    ["macro", "wage_growth", translate("Annual wage growth"), "%", -99.9999, 100],
    ["macro", "inflation_sigma", translate("Annual inflation volatility"), "%", 0, 100],
    ["macro", "real_estate_appreciation", translate("Yearly growth in property value"), "%", -99.9999, 100],
    ...ALLOCATION_FIELDS.map(([field, label]) => ["allocation", field, label, "%", 0, 100]),
  ]],
  [translate("Registered accounts, property, and insurance"), [
    ["accounts", "lif", translate("Life income fund balance"), "$"],
    ["accounts", "tfsa_room", translate("Unused TFSA contribution room"), "$"],
    ["accounts", "rrsp_room", translate("Your unused RRSP contribution room"), "$", 0],
    ["accounts", "spouse_lif", translate("Partner’s life income fund balance"), "$"],
    ["accounts", "spouse_tfsa_room", translate("Partner’s unused TFSA contribution room"), "$"],
    ["accounts", "mortgage_rate", translate("Mortgage interest rate"), "%"],
    ["accounts", "annual_mortgage_payment", translate("Annual mortgage payment"), "$"],
    ["accounts", "secondary_property_value", translate("Second property value"), "$"],
    ["accounts", "secondary_property_acb", translate("Second property adjusted cost base"), "$"],
    ["accounts", "term_life_coverage", translate("Term life insurance coverage"), "$"],
    ["accounts", "term_life_expiry_age", translate("Age when term insurance ends"), "year"],
    ["accounts", "permanent_life_coverage", translate("Permanent life insurance coverage"), "$"],
  ]],
  [translate("Tax and market scenarios"), [
    ["spending", "downturn_reduction_pct", translate("Retirement spending reduction after a down year"), "%", 0, 100],
    ["spending", "rpa_care_portion_pct", translate("Care portion of private seniors’ residence rent"), "%"],
    ["strategy", "capital_gains_inclusion_rate", translate("Capital gains inclusion assumption"), "%"],
    ["strategy", "stress_first_death_age", translate("First death age for survivor scenario"), "optional"],
    ["strategy", "cash_wedge_years", translate("Cash reserve in years of spending"), "year"],
  ]],
];

function NumberField({ label, value, kind, help, min, max, onChange }) {
  const percent = kind === "%";
  const money = kind === "$" || kind === "optionalMoney";
  const optional = kind === "optional" || kind === "optionalMoney";
  const display = percent && value != null ? Math.round(value * 1000000) / 10000 : value;
  return (
    <label>
      {label}{money ? " ($)" : percent ? " (%)" : ""}
      <input type="number" inputMode={kind === "year" || kind === "optional" ? "numeric" : "decimal"}
        step={percent ? "0.0001" : money ? "0.01" : "1"} min={min} max={max}
        value={display ?? ""} placeholder={kind === "optional" ? translate("Leave blank if not applicable") : undefined}
        onChange={(event) => onChange(
          event.target.value === "" && optional ? null : Number(event.target.value) / (percent ? 100 : 1),
        )}
      />
      {help && <small>{help}</small>}
    </label>
  );
}

function AllocationTotal({ allocation }) {
  const total = ALLOCATION_FIELDS.slice(0, -1)
    .reduce((sum, [field]) => sum + (allocation[field] || 0), 0) * 100;
  return (
    <p className={Math.abs(total - 100) > 0.01 ? "notice" : undefined}>
      {translate("Investment allocation totals")} {formatFixed(total, 1)}{translate("%. Aim for 100%.")}
    </p>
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
  const accountAllocations = plan.account_allocations ?? {};
  const changeAccountAllocation = (account, value) => {
    const next = { ...accountAllocations };
    if (value) next[account] = value;
    else delete next[account];
    onChange({ ...plan, account_allocations: next });
  };

  return (
    <>
      <details className="panel retirement-detail">
        <summary>{translate("Employment, pensions, and benefits")}</summary>
        <div className="retirement-fields">
          {["primary", ...(hasPartner ? ["spouse"] : [])].map((person) => (
            <React.Fragment key={person}>
              <NumberField label={person === "primary" ? translate("Your gross yearly pay") : translate("Partner’s gross yearly pay")} kind="$"
                value={plan.household[person].earned_income_current} onChange={(value) => changeProfile(person, "earned_income_current", value)} />
              <NumberField label={person === "primary" ? translate("Your annual investment contribution cap") : translate("Partner’s annual investment contribution cap")}
                kind="optionalMoney" min={0} value={plan.household[person].annual_investment_contribution}
                help={translate("Applies to available savings while working, in today’s dollars. Leave blank to invest available savings automatically.")}
                onChange={(value) => changeProfile(person, "annual_investment_contribution", value)} />
              {person === "primary" && (
                <NumberField label={translate("Your planned annual RRSP contribution")} kind="$" min={0}
                  value={plan.household.primary.annual_rrsp_contribution}
                  help={translate("Part of your annual investment cap. Uses available cash and starting RRSP room while you work.")}
                  onChange={(value) => changeProfile("primary", "annual_rrsp_contribution", value)} />
              )}
              <NumberField label={person === "primary" ? translate("Your years living in Canada") : translate("Partner’s years living in Canada")} kind="year"
                value={plan.household[person].years_in_canada} onChange={(value) => changeProfile(person, "years_in_canada", value)} />
            </React.Fragment>
          ))}
          <label>
            <input type="checkbox" checked={plan.household.is_autonomous_senior ?? true}
              onChange={(event) => change("household", "is_autonomous_senior", event.target.checked)} />
            {translate("Model independent living for home-support estimates")}
          </label>
          <label>
            <input type="checkbox" checked={plan.strategy.enable_pension_splitting}
              onChange={(event) => change("strategy", "enable_pension_splitting", event.target.checked)} />
            {translate("Compare eligible pension income splitting")}
          </label>
        </div>
      </details>
      {FINANCIAL_GROUPS.map(([title, fields]) => (
        <details className="panel retirement-detail" key={title}>
          <summary>{title}</summary>
          {title === translate("Economy and investments") && <AllocationTotal allocation={plan.allocation} />}
          <div className="retirement-fields">
            {fields.filter(([, field]) => hasPartner || !field.startsWith("spouse_")).map(([section, field, label, kind, min, max]) => (
              <NumberField key={field} label={label} kind={kind} min={min} max={max}
                value={plan[section][field]} onChange={(value) => change(section, field, value)} />
            ))}
          </div>
        </details>
      ))}
      <details className="panel retirement-detail">
        <summary>{translate("Investment allocation by account")}</summary>
        <p>{translate("Market simulations use the allocation and fee under Economy and investments for accounts without their own settings.")}</p>
        <div className="stack">
          {ALLOCATION_ACCOUNTS.filter(([account]) => hasPartner || !account.startsWith("spouse_")).map(([account, label]) => {
            const allocation = accountAllocations[account];
            return (
              <fieldset className="retirement-event" key={account}>
                <legend>{label}</legend>
                <label>
                  <input type="checkbox" checked={Boolean(allocation)}
                    onChange={(event) => changeAccountAllocation(account, event.target.checked ? { ...plan.allocation } : null)} />
                  {translate("Set account allocation and fee")}
                </label>
                {allocation && (
                  <>
                    <AllocationTotal allocation={allocation} />
                    <div className="retirement-fields">
                      {ALLOCATION_FIELDS.map(([field, fieldLabel]) => (
                        <NumberField key={field} label={fieldLabel} kind="%" min={0} max={100} value={allocation[field]}
                          onChange={(value) => changeAccountAllocation(account, { ...allocation, [field]: value })} />
                      ))}
                    </div>
                  </>
                )}
              </fieldset>
            );
          })}
        </div>
      </details>
      <details className="panel retirement-detail">
        <summary>{translate("One-time and recurring expenses or income")}</summary>
        <p>{translate("Include a major purchase, a gift, or money you expect to receive at a specific age.")}</p>
        <div className="stack">
          {events.map((event, index) => (
            <fieldset className="retirement-event" key={event.id || index}>
              <legend>{event.label || translate("Planned event")}</legend>
              <div className="retirement-fields">
                <label>{translate("Description")}<input value={event.label} onChange={(e) => changeEvent(index, "label", e.target.value)} /></label>
                <label>{translate("Type")}
                  <select value={event.type} onChange={(e) => changeEvent(index, "type", e.target.value)}>
                    <option value="OUTFLOW_EXPENSE">{translate("Expense")}</option><option value="OUTFLOW_GIFT">{translate("Gift")}</option>
                    <option value="INFLOW_TAX_FREE">{translate("Tax-free income")}</option><option value="INFLOW_TAXABLE">{translate("Taxable income")}</option>
                  </select>
                </label>
                <NumberField label={translate("Amount")} value={event.amount} kind="$" onChange={(value) => changeEvent(index, "amount", value)} />
                <label>{translate("Frequency")}
                  <select value={event.recurrence} onChange={(e) => changeEvent(index, "recurrence", e.target.value)}>
                    <option value="ONE_TIME">{translate("Once")}</option><option value="RECURRING_INTERVAL">{translate("Repeating")}</option>
                  </select>
                </label>
                {event.recurrence === "RECURRING_INTERVAL" ? (
                  <>
                    <NumberField label={translate("Start age")} value={event.start_age} kind="optional" onChange={(value) => changeEvent(index, "start_age", value)} />
                    <NumberField label={translate("End age")} value={event.end_age} kind="optional" onChange={(value) => changeEvent(index, "end_age", value)} />
                    <NumberField label={translate("Repeat every N years")} value={event.interval_years} kind="optional" onChange={(value) => changeEvent(index, "interval_years", value)} />
                  </>
                ) : (
                  <NumberField label={translate("Age when it happens")} value={event.target_age} kind="optional" onChange={(value) => changeEvent(index, "target_age", value)} />
                )}
              </div>
              <button type="button" className="secondary" onClick={() => onChange({ ...plan, lumpy_events: events.filter((_, i) => i !== index) })}>
                <Trash2 size={14} aria-hidden="true" /> {translate("Remove event")}
              </button>
            </fieldset>
          ))}
          <button type="button" className="secondary retirement-add-event" onClick={() => onChange({
            ...plan, lumpy_events: [...events, {
              id: crypto.randomUUID(), label: translate("Expense"), type: "OUTFLOW_EXPENSE", amount: 0, recurrence: "ONE_TIME",
              target_age: plan.household.primary.retirement_age,
            }],
          })}>
            <Plus size={16} aria-hidden="true" /> {translate("Add an event")}
          </button>
        </div>
      </details>
    </>
  );
}
