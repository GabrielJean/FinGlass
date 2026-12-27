import React from "react";
import {
  AlertTriangle, ArrowRight, Building, CheckCircle2, Clock, Home, ShieldCheck, Sliders, User, Users, Wallet,
} from "lucide-react";
import { formatMoney } from "../../utils/formatters";

export function RetirementSummary({
  plan, result, updateAndSimulate, onMaritalStatusChange, onShowAdvanced, onSave, saving,
}) {
  const scorecard = result?.scorecard;
  const comparison = result?.comparison;
  // Senior Mode Computed Helpers
  const baseQpp65 = plan.household.primary.qpp_monthly_at_65;
  const qppAt60 = Math.round(baseQpp65 * 0.64);
  const qppAt65 = Math.round(baseQpp65);
  const qppAt70 = Math.round(baseQpp65 * 1.42);

  const currentQppMult =
    plan.household.primary.qpp_start_age < 65
      ? 1.0 - (65 - plan.household.primary.qpp_start_age) * 12 * 0.006
      : plan.household.primary.qpp_start_age > 65
      ? 1.0 + (plan.household.primary.qpp_start_age - 65) * 12 * 0.007
      : 1.0;
  const primaryEstimatedQpp = Math.round(baseQpp65 * currentQppMult);

  const isCouple = plan.household.marital_status === "COUPLE";
  const hasSpouse = isCouple && plan.household.spouse !== null;
  const oasStartAge = plan.household.primary.oas_start_age;
  const oasMult = oasStartAge > 65 ? 1.0 + (oasStartAge - 65) * 12 * 0.006 : 1.0;
  const baseOas = 742;
  const estimatedOas = Math.round((hasSpouse ? baseOas * 2 : baseOas) * oasMult);

  const primaryDbMonthly = Math.round((plan.household.primary.db_pension_annual || 0) / 12);
  const spouseDbMonthly = hasSpouse
    ? Math.round((plan.household.spouse?.db_pension_annual || 0) / 12)
    : 0;
  const totalDbMonthly = primaryDbMonthly + spouseDbMonthly;

  const totalLiquidSavings =
    (plan.accounts.rrsp || 0) +
    (plan.accounts.tfsa || 0) +
    (plan.accounts.non_reg_market_value || 0) +
    (hasSpouse
      ? (plan.accounts.spouse_rrsp || 0) + (plan.accounts.spouse_tfsa || 0)
      : 0);

  const currentMonthlySpending = Math.round(plan.spending.go_go_spending / 12);

  const scrollToSection = (id) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.add("senior-lever-highlight");
      setTimeout(() => el.classList.remove("senior-lever-highlight"), 1600);
    }
  };

  const handleSelectQppAge = (age) => {
    updateAndSimulate((prev) => ({
      ...prev,
      household: {
        ...prev.household,
        primary: {
          ...prev.household.primary,
          qpp_start_age: age,
        },
      },
    }));
  };

  const handleSetBaseQpp = (val) => {
    updateAndSimulate((prev) => ({
      ...prev,
      household: {
        ...prev.household,
        primary: {
          ...prev.household.primary,
          qpp_monthly_at_65: Math.max(0, val),
        },
      },
    }));
  };

  const handleSetSpouseBaseQpp = (val) => {
    updateAndSimulate((prev) => ({
      ...prev,
      household: {
        ...prev.household,
        spouse: {
          ...(prev.household.spouse || {}),
          qpp_monthly_at_65: Math.max(0, val),
        },
      },
    }));
  };

  const handleSetPrimaryDbMonthly = (monthly) => {
    const annual = Math.max(0, monthly * 12);
    updateAndSimulate((prev) => ({
      ...prev,
      household: {
        ...prev.household,
        primary: {
          ...prev.household.primary,
          db_pension_annual: annual,
        },
      },
    }));
  };

  const handleSetSpouseDbMonthly = (monthly) => {
    const annual = Math.max(0, monthly * 12);
    updateAndSimulate((prev) => ({
      ...prev,
      household: {
        ...prev.household,
        spouse: {
          ...(prev.household.spouse || {}),
          db_pension_annual: annual,
        },
      },
    }));
  };

  const handleSelectOasAge = (age) => {
    updateAndSimulate((prev) => ({
      ...prev,
      household: {
        ...prev.household,
        primary: {
          ...prev.household.primary,
          oas_start_age: age,
        },
      },
    }));
  };

  const handleAdjustSpending = (monthlyAmount) => {
    const annual = Math.max(12000, monthlyAmount * 12);
    updateAndSimulate((prev) => ({
      ...prev,
      spending: {
        ...prev.spending,
        go_go_spending: annual,
        slow_go_spending: Math.round(annual * 0.85),
        no_go_spending: Math.round(annual * 0.75),
      },
    }));
  };

  const handleStepSpending = (deltaMonthly) => {
    handleAdjustSpending(currentMonthlySpending + deltaMonthly);
  };

  const handleQuickFixShortfall = () => {
    updateAndSimulate((prev) => {
      const next = JSON.parse(JSON.stringify(prev));
      if (next.household.primary.qpp_start_age < 65) {
        next.household.primary.qpp_start_age = 65;
      } else {
        const curMonthly = Math.round(next.spending.go_go_spending / 12);
        const newMonthly = Math.max(2500, curMonthly - 400);
        const annual = newMonthly * 12;
        next.spending.go_go_spending = annual;
        next.spending.slow_go_spending = Math.round(annual * 0.85);
        next.spending.no_go_spending = Math.round(annual * 0.75);
      }
      return next;
    });
  };

  const handleSetRrsp = (val) => {
    updateAndSimulate((prev) => ({
      ...prev,
      accounts: { ...prev.accounts, rrsp: Math.max(0, val) },
    }));
  };

  const handleSetTfsa = (val) => {
    updateAndSimulate((prev) => ({
      ...prev,
      accounts: { ...prev.accounts, tfsa: Math.max(0, val) },
    }));
  };

  const handleSetNonReg = (val) => {
    updateAndSimulate((prev) => {
      const nextVal = Math.max(0, val);
      const oldVal = prev.accounts.non_reg_market_value || 1;
      const ratio = (prev.accounts.non_reg_acb || 0) / oldVal;
      return {
        ...prev,
        accounts: {
          ...prev.accounts,
          non_reg_market_value: nextVal,
          non_reg_acb: Math.round(nextVal * (ratio > 0 && ratio <= 1 ? ratio : 0.75)),
        },
      };
    });
  };

  const handleSetHomeValue = (val) => {
    updateAndSimulate((prev) => ({
      ...prev,
      accounts: { ...prev.accounts, primary_residence_value: Math.max(0, val) },
    }));
  };


  return (
    <div className="senior-container">
      {/* 1. Solvency Hero Banner */}
      <div className={`senior-hero ${scorecard?.plan_success ? "success" : "warning"}`}>
        <div className="senior-hero-content">
          <div className="senior-hero-icon">
            {scorecard?.plan_success ? <CheckCircle2 size={38} /> : <AlertTriangle size={38} />}
          </div>
          <div>
            <h2 className="senior-hero-title">
              {scorecard?.plan_success
                ? "You're In Great Shape! Your Money Will Last Past Age 95"
                : `Heads Up: Your Savings Might Run Low Around Age ${scorecard?.shortfall_age}`}
            </h2>
            <p className="senior-hero-desc">
              {scorecard?.plan_success
                ? "Your pensions, government benefits, and personal savings comfortably cover all your monthly bills for life. You don't have to worry about running out of money."
                : "Don't panic! Usually a small tweak to your monthly spending or waiting an extra year or two to take your Quebec pension completely fixes this."}
            </p>
          </div>
        </div>

        <div className="senior-hero-pills">
          {scorecard?.plan_success ? (
            <>
              <div className="senior-hero-pill">
                <span className="senior-hero-pill-label">Leaving to Family (Net Estate)</span>
                <span className="senior-hero-pill-value" style={{ color: "var(--accent-secondary)" }}>
                  {formatMoney(scorecard.net_after_tax_estate)}
                </span>
              </div>
              {comparison?.taxes_saved > 0 && (
                <div className="senior-hero-pill">
                  <span className="senior-hero-pill-label">Smart Tax Savings</span>
                  <span className="senior-hero-pill-value" style={{ color: "var(--positive)" }}>
                    +{formatMoney(comparison.taxes_saved)}
                  </span>
                </div>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={handleQuickFixShortfall}
              style={{ fontSize: "1rem", padding: "0.85rem 1.4rem" }}
            >
              <ShieldCheck size={18} /> Fix This For Me in 1 Click
            </button>
          )}
        </div>
      </div>

      {/* 2. Monthly Spendable Paycheck Card */}
      <div className="senior-card">
        <div className="senior-paycheck-container">
          <div>
            <div className="senior-card-header">
              <h3>Your Monthly Spendable Paycheck</h3>
              <p>Clear cash in your pocket every month, after all Quebec & Federal taxes are paid.</p>
            </div>
            <div className="senior-paycheck-figure">
              {formatMoney(scorecard?.average_monthly_after_tax_income || 0)}
              <span style={{ fontSize: "1.2rem", fontWeight: "600", color: "var(--text-muted)", marginLeft: "0.5rem" }}>
                / month
              </span>
            </div>
            <p className="senior-paycheck-sub">
              Annual take-home income: <strong>{formatMoney((scorecard?.average_monthly_after_tax_income || 0) * 12)} / year</strong>
            </p>
            <p style={{ color: "var(--text-fine)", fontSize: "0.88rem", marginTop: "0.5rem" }}>
              💡 All provincial (Revenu Québec) and federal (CRA) taxes and deductions are already paid. This is yours to spend on groceries, hobbies, dining, gas, and family.
            </p>
          </div>

          <div className="senior-stepper-box">
            <label style={{ fontWeight: "700", color: "var(--text-main)", fontSize: "0.98rem", display: "block", marginBottom: "0.5rem" }}>
              Change Target Monthly Spending:
            </label>
            <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", marginBottom: "0.75rem" }}>
              <button
                type="button"
                className="secondary"
                onClick={() => handleStepSpending(-250)}
                style={{ flex: 1, padding: "0.7rem 0.5rem", fontSize: "0.95rem" }}
              >
                ➖ $250 Less
              </button>
              <div style={{ textAlign: "center", minWidth: "110px" }}>
                <span style={{ fontSize: "1.3rem", fontWeight: "800", color: "var(--accent)", fontFamily: "var(--font-mono)" }}>
                  {formatMoney(currentMonthlySpending)}
                </span>
                <span style={{ display: "block", fontSize: "0.75rem", color: "var(--text-fine)" }}>target / mo</span>
              </div>
              <button
                type="button"
                className="secondary"
                onClick={() => handleStepSpending(250)}
                style={{ flex: 1, padding: "0.7rem 0.5rem", fontSize: "0.95rem" }}
              >
                ➕ $250 More
              </button>
            </div>

            <div style={{ fontSize: "0.82rem", color: "var(--text-muted)", marginBottom: "0.35rem" }}>Quick amounts:</div>
            <div className="senior-preset-row">
              {[3500, 4500, 5000, 6000, 7500].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  className={`senior-preset-btn ${currentMonthlySpending === amt ? "active" : ""}`}
                  onClick={() => handleAdjustSpending(amt)}
                >
                  ${(amt / 1000).toFixed(amt % 1000 === 0 ? 0 : 1)}k/mo
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 3. Where Does Your Money Come From? */}
      <div className="senior-card">
        <div className="senior-card-header">
          <h3>Where Does Your Monthly Money Come From?</h3>
          <p>A simple breakdown of your guaranteed government pensions and personal nest egg (click any card to adjust):</p>
        </div>

        <div className="senior-income-grid">
          {/* QPP */}
          <div
            className="senior-income-item"
            role="button"
            tabIndex={0}
            onClick={() => scrollToSection("lever-qpp")}
            onKeyDown={(e) => e.key === "Enter" && scrollToSection("lever-qpp")}
            title="Click to jump to QPP start age & benchmark settings"
          >
            <div>
              <div className="senior-income-header">
                <div className="senior-income-icon">🇨🇦</div>
                <span className="senior-income-edit-badge"><Sliders size={12} /> Adjust</span>
              </div>
              <h4 className="senior-income-name">Quebec Pension (RRQ / QPP)</h4>
              <div className="senior-income-val">{formatMoney(primaryEstimatedQpp)} <span style={{ fontSize: "0.9rem", color: "var(--text-fine)" }}>/mo</span></div>
            </div>
            <p className="senior-income-desc">
              Guaranteed for life by the Quebec government. Increases with inflation every January.
              {plan.household.primary.qpp_start_age !== 65 && ` (Started at age ${plan.household.primary.qpp_start_age})`}
            </p>
          </div>

          {/* OAS */}
          <div
            className="senior-income-item"
            role="button"
            tabIndex={0}
            onClick={() => scrollToSection("lever-oas")}
            onKeyDown={(e) => e.key === "Enter" && scrollToSection("lever-oas")}
            title="Click to jump to OAS & household status settings"
          >
            <div>
              <div className="senior-income-header">
                <div className="senior-income-icon">🍁</div>
                <span className="senior-income-edit-badge"><Sliders size={12} /> Adjust</span>
              </div>
              <h4 className="senior-income-name">Old Age Security (OAS)</h4>
              <div className="senior-income-val">~{formatMoney(estimatedOas)} <span style={{ fontSize: "0.9rem", color: "var(--text-fine)" }}>/mo</span></div>
            </div>
            <p className="senior-income-desc">
              Monthly federal pension paid to all Canadian residents who have lived in Canada for 40+ years.
              {oasStartAge !== 65 && ` (Started at age ${oasStartAge})`}
            </p>
          </div>

          {/* DB Pension */}
          <div
            className="senior-income-item"
            role="button"
            tabIndex={0}
            onClick={() => scrollToSection("lever-db-pension")}
            onKeyDown={(e) => e.key === "Enter" && scrollToSection("lever-db-pension")}
            title="Click to enter your company or workplace pension"
          >
            <div>
              <div className="senior-income-header">
                <div className="senior-income-icon">💼</div>
                <span className="senior-income-edit-badge"><Sliders size={12} /> Adjust</span>
              </div>
              <h4 className="senior-income-name">Workplace Pension</h4>
              <div className="senior-income-val" style={{ color: totalDbMonthly > 0 ? "var(--positive)" : "var(--text-fine)" }}>
                {totalDbMonthly > 0 ? `${formatMoney(totalDbMonthly)} /mo` : "$0 /mo"}
              </div>
            </div>
            <p className="senior-income-desc">
              {totalDbMonthly > 0
                ? "Guaranteed monthly company defined benefit pension."
                : "No company pension entered. Click to add your monthly employer pension."}
            </p>
          </div>

          {/* Personal Savings */}
          <div
            className="senior-income-item"
            role="button"
            tabIndex={0}
            onClick={() => scrollToSection("lever-nest-egg")}
            onKeyDown={(e) => e.key === "Enter" && scrollToSection("lever-nest-egg")}
            title="Click to adjust your RRSP, TFSA, and non-registered balances"
          >
            <div>
              <div className="senior-income-header">
                <div className="senior-income-icon">🏦</div>
                <span className="senior-income-edit-badge"><Sliders size={12} /> Adjust</span>
              </div>
              <h4 className="senior-income-name">Your Personal Savings</h4>
              <div className="senior-income-val" style={{ color: "var(--accent)" }}>
                {formatMoney(totalLiquidSavings)}
              </div>
            </div>
            <p className="senior-income-desc">
              Total liquid nest egg in RRSP, TFSA & Non-Registered. Automatically drawn down in the most tax-friendly sequence to cover your spending.
            </p>
          </div>
        </div>
      </div>

      {/* 4. 4 Simple Decisions You Control */}
      <div className="senior-card">
        <div className="senior-card-header">
          <h3>4 Simple Decisions You Control</h3>
          <p>Click any option below to see how it instantly changes your monthly money and peace of mind:</p>
        </div>

        {/* Decision 1: QPP Start Age & Benchmark */}
        <div id="lever-qpp" style={{ marginBottom: "2.5rem", padding: "0.5rem", transition: "all 0.3s ease" }}>
          <h4 style={{ fontSize: "1.1rem", color: "var(--text-main)", marginBottom: "0.5rem", display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <Clock size={18} color="var(--accent)" /> 1. When do you want to start taking your Quebec Pension (QPP)?
          </h4>
          <p style={{ color: "var(--text-muted)", fontSize: "0.92rem", marginBottom: "1rem" }}>
            You can start QPP anytime between 60 and 70. Starting early gets you cash sooner, but waiting gives you a permanently bigger check every month for the rest of your life.
          </p>

          <div className="senior-choice-grid">
            {/* Age 60 */}
            <div
              className={`senior-choice-card ${plan.household.primary.qpp_start_age === 60 ? "selected" : ""}`}
              onClick={() => handleSelectQppAge(60)}
            >
              <span className="senior-choice-badge early">Take it Early (Age 60)</span>
              <div className="senior-choice-title">Age 60</div>
              <div className="senior-choice-amount">{formatMoney(qppAt60)} / mo</div>
              <p className="senior-choice-note">
                You get checks 5 years earlier, but they are permanently <strong>36% smaller</strong> for life. Good if you want to stop working immediately.
              </p>
            </div>

            {/* Age 65 */}
            <div
              className={`senior-choice-card ${plan.household.primary.qpp_start_age === 65 ? "selected" : ""}`}
              onClick={() => handleSelectQppAge(65)}
            >
              <span className="senior-choice-badge default">Standard Age (Age 65)</span>
              <div className="senior-choice-title">Age 65</div>
              <div className="senior-choice-amount">{formatMoney(qppAt65)} / mo</div>
              <p className="senior-choice-note">
                The normal retirement age in Quebec. You receive <strong>100%</strong> of your benchmark pension.
              </p>
            </div>

            {/* Age 70 */}
            <div
              className={`senior-choice-card ${plan.household.primary.qpp_start_age === 70 ? "selected" : ""}`}
              onClick={() => handleSelectQppAge(70)}
            >
              <span className="senior-choice-badge bonus">+42% Bonus Cash (Age 70)</span>
              <div className="senior-choice-title">Age 70</div>
              <div className="senior-choice-amount">{formatMoney(qppAt70)} / mo</div>
              <p className="senior-choice-note">
                Wait until 70 and the Quebec government permanently gives you <strong>+42% more cash</strong> every single month for life.
              </p>
            </div>
          </div>

          {/* Custom QPP Statement Benchmark */}
          <div style={{ marginTop: "1.25rem", padding: "1rem 1.25rem", background: "var(--bg-subtle)", border: "1px solid var(--border-dim)", borderRadius: "var(--radius-md)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem" }}>
              <div>
                <label style={{ fontWeight: "700", color: "var(--text-main)", display: "block", fontSize: "0.92rem", marginBottom: "0.2rem" }}>
                  Estimated QPP at Age 65 (from your Statement of Participation):
                </label>
                <span style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
                  Retraite Québec 2026 maximum is $1,507.65/mo. Enter your actual statement amount if lower:
                </span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <div style={{ position: "relative" }}>
                  <span style={{ position: "absolute", left: "0.75rem", top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)", fontWeight: "700" }}>$</span>
                  <input
                    type="number"
                    step="25"
                    min="0"
                    max="2500"
                    value={baseQpp65}
                    onChange={(e) => handleSetBaseQpp(parseFloat(e.target.value) || 0)}
                    style={{ paddingLeft: "1.8rem", width: "130px", fontSize: "1rem", fontWeight: "700" }}
                  />
                </div>
                <button
                  type="button"
                  className="secondary"
                  style={{ padding: "0.45rem 0.75rem", fontSize: "0.8rem" }}
                  onClick={() => handleSetBaseQpp(1507.65)}
                  title="Reset to 2026 Quebec Maximum"
                >
                  Reset to Max
                </button>
              </div>
            </div>

            {hasSpouse && (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem", marginTop: "1rem", paddingTop: "0.75rem", borderTop: "1px dashed var(--border-dim)" }}>
                <div>
                  <label style={{ fontWeight: "700", color: "var(--text-main)", display: "block", fontSize: "0.92rem", marginBottom: "0.2rem" }}>
                    Spouse Estimated QPP at Age 65:
                  </label>
                  <span style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
                    From spouse's Retraite Québec Statement of Participation:
                  </span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <div style={{ position: "relative" }}>
                    <span style={{ position: "absolute", left: "0.75rem", top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)", fontWeight: "700" }}>$</span>
                    <input
                      type="number"
                      step="25"
                      min="0"
                      max="2500"
                      value={plan.household.spouse.qpp_monthly_at_65}
                      onChange={(e) => handleSetSpouseBaseQpp(parseFloat(e.target.value) || 0)}
                      style={{ paddingLeft: "1.8rem", width: "130px", fontSize: "1rem", fontWeight: "700" }}
                    />
                  </div>
                  <button
                    type="button"
                    className="secondary"
                    style={{ padding: "0.45rem 0.75rem", fontSize: "0.8rem" }}
                    onClick={() => handleSetSpouseBaseQpp(1507.65)}
                    title="Reset to 2026 Quebec Maximum"
                  >
                    Reset to Max
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Decision 2: Current Nest Egg */}
        <div id="lever-nest-egg" style={{ marginBottom: "2.5rem", padding: "0.5rem", transition: "all 0.3s ease" }}>
          <h4 style={{ fontSize: "1.1rem", color: "var(--text-main)", marginBottom: "0.5rem", display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <Wallet size={18} color="var(--accent)" /> 2. What do you have saved in your nest egg?
          </h4>
          <p style={{ color: "var(--text-muted)", fontSize: "0.92rem", marginBottom: "1rem" }}>
            Click a quick button or type your current balance across your accounts:
          </p>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "1.25rem" }}>
            {/* RRSP */}
            <div className="senior-stepper-box">
              <label style={{ fontWeight: "700", color: "var(--text-main)", display: "block", marginBottom: "0.4rem" }}>
                RRSP / RRIF Savings:
              </label>
              <input
                type="number"
                step="5000"
                value={plan.accounts.rrsp}
                onChange={(e) => handleSetRrsp(parseFloat(e.target.value) || 0)}
                style={{ fontSize: "1.1rem", fontWeight: "700", marginBottom: "0.6rem" }}
              />
              <div className="senior-preset-row">
                {[150000, 250000, 350000, 500000].map((v) => (
                  <button
                    key={v}
                    type="button"
                    className={`senior-preset-btn ${plan.accounts.rrsp === v ? "active" : ""}`}
                    onClick={() => handleSetRrsp(v)}
                  >
                    ${v / 1000}k
                  </button>
                ))}
              </div>
            </div>

            {/* TFSA */}
            <div className="senior-stepper-box">
              <label style={{ fontWeight: "700", color: "var(--text-main)", display: "block", marginBottom: "0.4rem" }}>
                TFSA (Tax-Free Savings):
              </label>
              <input
                type="number"
                step="5000"
                value={plan.accounts.tfsa}
                onChange={(e) => handleSetTfsa(parseFloat(e.target.value) || 0)}
                style={{ fontSize: "1.1rem", fontWeight: "700", marginBottom: "0.6rem" }}
              />
              <div className="senior-preset-row">
                {[30000, 60000, 95000, 150000].map((v) => (
                  <button
                    key={v}
                    type="button"
                    className={`senior-preset-btn ${plan.accounts.tfsa === v ? "active" : ""}`}
                    onClick={() => handleSetTfsa(v)}
                  >
                    ${v / 1000}k
                  </button>
                ))}
              </div>
            </div>

            {/* Non-Registered */}
            <div className="senior-stepper-box">
              <label style={{ fontWeight: "700", color: "var(--text-main)", display: "block", marginBottom: "0.4rem" }}>
                Non-Registered (Taxable Savings):
              </label>
              <input
                type="number"
                step="5000"
                value={plan.accounts.non_reg_market_value || 0}
                onChange={(e) => handleSetNonReg(parseFloat(e.target.value) || 0)}
                style={{ fontSize: "1.1rem", fontWeight: "700", marginBottom: "0.6rem" }}
              />
              <div className="senior-preset-row">
                {[0, 50000, 120000, 250000].map((v) => (
                  <button
                    key={v}
                    type="button"
                    className={`senior-preset-btn ${plan.accounts.non_reg_market_value === v ? "active" : ""}`}
                    onClick={() => handleSetNonReg(v)}
                  >
                    {v === 0 ? "$0" : `$${v / 1000}k`}
                  </button>
                ))}
              </div>
            </div>

            {/* Home */}
            <div className="senior-stepper-box">
              <label style={{ fontWeight: "700", color: "var(--text-main)", display: "block", marginBottom: "0.4rem" }}>
                Family Home Value:
              </label>
              <input
                type="number"
                step="25000"
                value={plan.accounts.primary_residence_value}
                onChange={(e) => handleSetHomeValue(parseFloat(e.target.value) || 0)}
                style={{ fontSize: "1.1rem", fontWeight: "700", marginBottom: "0.6rem" }}
              />
              <div className="senior-preset-row">
                {[0, 450000, 650000, 850000].map((v) => (
                  <button
                    key={v}
                    type="button"
                    className={`senior-preset-btn ${plan.accounts.primary_residence_value === v ? "active" : ""}`}
                    onClick={() => handleSetHomeValue(v)}
                  >
                    {v === 0 ? "No Home" : `$${v / 1000}k`}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Total breakdown badge matching top card */}
          <div style={{ marginTop: "1rem", padding: "0.75rem 1rem", background: "var(--accent-soft)", border: "1px solid var(--border-panel)", borderRadius: "var(--radius-md)", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem" }}>
            <span style={{ fontSize: "0.9rem", color: "var(--text-main)" }}>
              🏦 <strong>Total Liquid Nest Egg:</strong> {formatMoney(plan.accounts.rrsp || 0)} (RRSP) + {formatMoney(plan.accounts.tfsa || 0)} (TFSA) + {formatMoney(plan.accounts.non_reg_market_value || 0)} (Non-Reg){hasSpouse ? ` + ${formatMoney((plan.accounts.spouse_rrsp || 0) + (plan.accounts.spouse_tfsa || 0))} (Spouse)` : ""}
            </span>
            <strong style={{ fontSize: "1rem", color: "var(--accent)" }}>= {formatMoney(totalLiquidSavings)}</strong>
          </div>
        </div>

        {/* Decision 3: Workplace / Company Pension */}
        <div id="lever-db-pension" style={{ marginBottom: "2.5rem", padding: "0.5rem", transition: "all 0.3s ease" }}>
          <h4 style={{ fontSize: "1.1rem", color: "var(--text-main)", marginBottom: "0.5rem", display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <Building size={18} color="var(--accent)" /> 3. Do you have a Workplace or Company Pension?
          </h4>
          <p style={{ color: "var(--text-muted)", fontSize: "0.92rem", marginBottom: "1rem" }}>
            If you or your employer contributed to a Defined Benefit (DB) pension (e.g. government, RREGOP, healthcare, education, or corporate pension plan), enter your monthly income:
          </p>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "1.25rem" }}>
            {/* Primary DB Pension */}
            <div className="senior-stepper-box">
              <label style={{ fontWeight: "700", color: "var(--text-main)", display: "block", marginBottom: "0.4rem" }}>
                Your Monthly Company Pension:
              </label>
              <input
                type="number"
                step="100"
                value={primaryDbMonthly}
                onChange={(e) => handleSetPrimaryDbMonthly(parseFloat(e.target.value) || 0)}
                style={{ fontSize: "1.1rem", fontWeight: "700", marginBottom: "0.6rem" }}
              />
              <div className="senior-preset-row">
                {[0, 1000, 2000, 3500, 5000].map((v) => (
                  <button
                    key={v}
                    type="button"
                    className={`senior-preset-btn ${primaryDbMonthly === v ? "active" : ""}`}
                    onClick={() => handleSetPrimaryDbMonthly(v)}
                  >
                    {v === 0 ? "$0/mo" : `$${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k/mo`}
                  </button>
                ))}
              </div>
              <span style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: "0.4rem", display: "block" }}>
                Annual: {formatMoney(plan.household.primary.db_pension_annual || 0)}/yr
              </span>
            </div>

            {/* Spouse DB Pension (if couple) */}
            {hasSpouse && (
              <div className="senior-stepper-box">
                <label style={{ fontWeight: "700", color: "var(--text-main)", display: "block", marginBottom: "0.4rem" }}>
                  Spouse's Monthly Company Pension:
                </label>
                <input
                  type="number"
                  step="100"
                  value={spouseDbMonthly}
                  onChange={(e) => handleSetSpouseDbMonthly(parseFloat(e.target.value) || 0)}
                  style={{ fontSize: "1.1rem", fontWeight: "700", marginBottom: "0.6rem" }}
                />
                <div className="senior-preset-row">
                  {[0, 1000, 2000, 3500].map((v) => (
                    <button
                      key={v}
                      type="button"
                      className={`senior-preset-btn ${spouseDbMonthly === v ? "active" : ""}`}
                      onClick={() => handleSetSpouseDbMonthly(v)}
                    >
                      {v === 0 ? "$0/mo" : `$${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k/mo`}
                    </button>
                  ))}
                </div>
                <span style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: "0.4rem", display: "block" }}>
                  Annual: {formatMoney(plan.household.spouse?.db_pension_annual || 0)}/yr
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Decision 4: OAS & Marital Status */}
        <div id="lever-oas" style={{ padding: "0.5rem", transition: "all 0.3s ease" }}>
          <h4 style={{ fontSize: "1.1rem", color: "var(--text-main)", marginBottom: "0.5rem", display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <Users size={18} color="var(--accent)" /> 4. Old Age Security (OAS) & Household Status
          </h4>
          <p style={{ color: "var(--text-muted)", fontSize: "0.92rem", marginBottom: "0.75rem" }}>
            Select whether you are planning alone or with a partner, and choose your preferred OAS start age:
          </p>

          <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", marginTop: "0.75rem" }}>
            <button
              type="button"
              className={!isCouple ? "primary" : "secondary"}
              onClick={() => onMaritalStatusChange("SINGLE")}
              style={{ padding: "0.85rem 1.6rem", fontSize: "1rem" }}
            >
              <User size={18} /> Just Myself (Single)
            </button>
            <button
              type="button"
              className={isCouple ? "primary" : "secondary"}
              onClick={() => onMaritalStatusChange("COUPLE")}
              style={{ padding: "0.85rem 1.6rem", fontSize: "1rem" }}
            >
              <Users size={18} /> My Partner & Me (Couple)
            </button>
          </div>

          {/* OAS Start Age Options */}
          <div style={{ marginTop: "1.25rem", padding: "1rem 1.25rem", background: "var(--bg-subtle)", border: "1px solid var(--border-dim)", borderRadius: "var(--radius-md)" }}>
            <label style={{ fontWeight: "700", color: "var(--text-main)", display: "block", fontSize: "0.92rem", marginBottom: "0.5rem" }}>
              Federal OAS Start Age:
            </label>
            <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
              <button
                type="button"
                className={`senior-preset-btn ${oasStartAge === 65 ? "active" : ""}`}
                onClick={() => handleSelectOasAge(65)}
                style={{ padding: "0.6rem 1.2rem", fontSize: "0.95rem" }}
              >
                Age 65 (Standard ~${hasSpouse ? "1,484" : "742"}/mo)
              </button>
              <button
                type="button"
                className={`senior-preset-btn ${oasStartAge === 70 ? "active" : ""}`}
                onClick={() => handleSelectOasAge(70)}
                style={{ padding: "0.6rem 1.2rem", fontSize: "0.95rem" }}
              >
                Age 70 (+36% Bonus ~${hasSpouse ? "2,018" : "1,009"}/mo)
              </button>
            </div>
            <span style={{ fontSize: "0.82rem", color: "var(--text-muted)", display: "block", marginTop: "0.5rem" }}>
              Federal OAS can begin at 65 or be voluntarily deferred up to age 70 for an extra +7.2% per year for life (+36% total).
            </span>
          </div>

          {hasSpouse && plan.strategy.enable_pension_splitting && (
            <div style={{ marginTop: "1rem", padding: "1rem 1.25rem", background: "var(--accent-soft)", border: "1px solid var(--border-panel)", borderRadius: "var(--radius-md)" }}>
              <p style={{ margin: 0, fontSize: "0.92rem", color: "var(--text-main)" }}>
                ✨ <strong>Pension Income Splitting Active:</strong> We automatically split eligible pension income between you and your spouse to keep you both in lower tax brackets and protect your OAS checks from clawbacks.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* 5. Key Financial Tips */}
      <div className="senior-card">
        <div className="senior-card-header">
          <h3>Key Tips from Your Financial Co-Pilot</h3>
          <p>Three essential rules every Quebec retiree should know:</p>
        </div>

        <div className="senior-tips-grid">
          <div className="senior-tip-item">
            <div className="senior-tip-icon">🛡️</div>
            <div>
              <h4 className="senior-tip-title">The RRSP Tax Trick</h4>
              <p className="senior-tip-text">
                Compare the lifetime tax impact of the two withdrawal strategies in the advanced report.
                {comparison?.taxes_saved != null && (
                  <> Estimated lifetime tax savings with RRSP meltdown: <strong>{formatMoney(comparison.taxes_saved)}</strong>.</>
                )}
              </p>
            </div>
          </div>

          <div className="senior-tip-item">
            <div className="senior-tip-icon">🏡</div>
            <div>
              <h4 className="senior-tip-title">Your Home Is 100% Tax-Free</h4>
              <p className="senior-tip-text">
                In Quebec and Canada, your family home is completely exempt from capital gains tax. If you sell or pass it down to your kids, the government takes $0 of the profit.
              </p>
            </div>
          </div>

          <div className="senior-tip-item">
            <div className="senior-tip-icon">📜</div>
            <div>
              <h4 className="senior-tip-title">Get a Quebec Notarized Will</h4>
              <p className="senior-tip-text">
                In Quebec, a will drafted by a notary avoids months of court probate delays and legal fees for your heirs. If you don't have one yet, an afternoon with a notary will save your family immense stress.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* 6. Footer Actions */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "1rem", marginTop: "0.5rem", marginBottom: "2rem" }}>
        <button
          type="button"
          onClick={onSave}
          disabled={saving}
          style={{ padding: "0.9rem 1.75rem", fontSize: "1.05rem", fontWeight: "800" }}
        >
          <CheckCircle2 size={18} /> Save My Numbers
        </button>

        <button
          type="button"
          className="secondary"
          onClick={onShowAdvanced}
          style={{ padding: "0.85rem 1.35rem", fontSize: "0.95rem" }}
        >
          See Full Financial Analyst Report & Spreadsheets <ArrowRight size={16} />
        </button>
      </div>
    </div>
  );
}
