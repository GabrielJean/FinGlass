import { translate } from "../../i18n.js";
import React, { useRef, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";

const STEPS = [
  { title: translate("Household"), description: translate("Set the ages used for your projection and choose whether to plan with a partner.") },
  { title: translate("Spending"), description: translate("Estimate what your household will spend each month in today’s dollars. Include housing, bills, and everyday expenses.") },
  { title: translate("Savings and home"), description: translate("Enter current balances from your statements. Enter zero for accounts or property you don’t have.") },
  { title: translate("Income"), description: translate("Use your pension statements for estimates before tax. Review any sample values before calculating.") },
];

function AmountField({ label, value, onChange, hint, step = "0.01", min = 0, max }) {
  return (
    <label>
      {label}
      <input type="number" inputMode="decimal" step={step} min={min} max={max} required value={value ?? ""}
        onFocus={(event) => event.target.select()}
        onChange={(event) => onChange(event.target.value === "" ? "" : Number(event.target.value))}
      />
      {hint && <small>{hint}</small>}
    </label>
  );
}

function monthlyValue(value) {
  return value === "" ? "" : Math.round((value || 0) / 12 * 100) / 100;
}

export function RetirementBasics({ plan, onChange, onMaritalStatusChange, onComplete, onAdvanced, onSources }) {
  const [step, setStep] = useState(0);
  const heading = useRef(null);
  const { household, accounts, spending } = plan;
  const couple = household.marital_status === "COUPLE" && Boolean(household.spouse);
  const profile = (person, field, value) => onChange({
    ...plan,
    household: { ...household, [person]: { ...household[person], [field]: value } },
  });
  const change = (section, field, value) => onChange({
    ...plan,
    [section]: { ...plan[section], [field]: value },
  });
  const changeStep = (next) => {
    setStep(next);
    heading.current?.focus();
  };
  const advance = (event) => {
    event.preventDefault();
    if (step + 1 === STEPS.length) onComplete();
    else changeStep(step + 1);
  };

  return (
    <section className="retirement-setup">
      <ol className="retirement-steps" aria-label={translate("Plan setup progress")}>
        {STEPS.map(({ title }, index) => (
          <li key={title} aria-current={index === step ? "step" : undefined}>
            <span>{index + 1}</span> {title}
          </li>
        ))}
      </ol>
      <form className="panel retirement-step-panel" onSubmit={advance}>
        <header className="retirement-section-heading">
          <div>
            <h2 ref={heading} tabIndex={-1}>{STEPS[step].title}</h2>
            <p>{STEPS[step].description}</p>
          </div>
          {step > 0 && <button type="button" className="secondary" onClick={onSources}>{translate("Review FinGlass data")}</button>}
        </header>

        {step === 0 && (
          <div className="retirement-fields">
            <label>{translate("Who is included?")}
              <select value={household.marital_status} onChange={(event) => onMaritalStatusChange(event.target.value)}>
                <option value="SINGLE">{translate("Just me")}</option>
                <option value="COUPLE">{translate("Me and my partner")}</option>
              </select>
            </label>
            {["primary", ...(couple ? ["spouse"] : [])].map((person) => (
              <React.Fragment key={person}>
                <AmountField label={person === "primary" ? translate("Your age now") : translate("Partner’s age now")} value={household[person].current_age} step="1" min={18} max={120} onChange={(value) => profile(person, "current_age", value)} />
                <AmountField label={person === "primary" ? translate("Your retirement age") : translate("Partner’s retirement age")} value={household[person].retirement_age} step="1" min={18} max={120}
                  hint={translate("Already retired? Enter the age you stopped working.")} onChange={(value) => profile(person, "retirement_age", value)} />
                <AmountField label={person === "primary" ? translate("Plan to your age") : translate("Plan to partner’s age")} value={household[person].life_expectancy_age} step="1"
                  min={Math.max(household[person].current_age || 18, household[person].retirement_age || 18)} max={120}
                  onChange={(value) => profile(person, "life_expectancy_age", value)} />
              </React.Fragment>
            ))}
          </div>
        )}

        {step === 1 && (
          <div className="retirement-fields">
            {[
              ["go_go_spending", translate("Monthly spending before age 75")],
              ["slow_go_spending", translate("Monthly spending from age 75 to 84")],
              ["no_go_spending", translate("Monthly spending from age 85")],
            ].map(([field, label]) => (
              <AmountField key={field} label={label} value={monthlyValue(spending[field])}
                onChange={(value) => change("spending", field, value === "" ? "" : Math.round(value * 1200) / 100)} />
            ))}
          </div>
        )}

        {step === 2 && (
          <div className="retirement-fields retirement-savings">
            {[
              ["rrsp", translate("RRSP and RRIF savings"), translate("Retirement accounts from which withdrawals are generally taxable.")],
              ["tfsa", translate("TFSA savings"), translate("Your tax-free savings account balance.")],
              ...(couple ? [["spouse_rrsp", translate("Partner’s RRSP and RRIF savings")], ["spouse_tfsa", translate("Partner’s TFSA savings")]] : []),
              ["non_reg_market_value", translate("Investments outside registered accounts")],
              ["non_reg_acb", translate("Cost basis of those investments"), translate("Use the adjusted cost base from your records. It may differ from today’s value.")],
              ["primary_residence_value", translate("Estimated home value")],
              ["mortgage_balance", translate("Mortgage still owed")],
            ].map(([field, label, hint]) => (
              <AmountField key={field} label={label} hint={hint} value={accounts[field]} onChange={(value) => change("accounts", field, value)} />
            ))}
          </div>
        )}

        {step === 3 && (
          <div className="retirement-fields">
            {["primary", ...(couple ? ["spouse"] : [])].map((person) => (
              <React.Fragment key={person}>
                <AmountField label={person === "primary" ? translate("Your yearly pay before retirement") : translate("Partner’s yearly pay before retirement")}
                  value={household[person].earned_income_current} onChange={(value) => profile(person, "earned_income_current", value)} />
                <AmountField label={person === "primary" ? translate("Your monthly Québec Pension Plan estimate at 65") : translate("Partner’s monthly Québec Pension Plan estimate at 65")}
                  value={household[person].qpp_monthly_at_65} hint={translate("Use the age-65 estimate from your QPP statement, even if you plan to start at a different age.")}
                  onChange={(value) => profile(person, "qpp_monthly_at_65", value)} />
                <AmountField label={person === "primary" ? translate("Your monthly workplace pension") : translate("Partner’s monthly workplace pension")}
                  value={monthlyValue(household[person].db_pension_annual)} hint={translate("Enter zero if there’s no workplace pension.")}
                  onChange={(value) => profile(person, "db_pension_annual", value === "" ? "" : Math.round(value * 1200) / 100)} />
              </React.Fragment>
            ))}
          </div>
        )}

        <footer className="retirement-form-actions">
          {step > 0 ? (
            <button type="button" className="secondary" onClick={() => changeStep(step - 1)}><ArrowLeft size={16} aria-hidden="true" /> {translate("Back")}</button>
          ) : (
            <button type="button" className="secondary" onClick={onAdvanced}>{translate("Open detailed assumptions")}</button>
          )}
          <button type="submit">{step + 1 === STEPS.length ? translate("Calculate my plan") : translate("Continue")} <ArrowRight size={16} aria-hidden="true" /></button>
        </footer>
      </form>
    </section>
  );
}
