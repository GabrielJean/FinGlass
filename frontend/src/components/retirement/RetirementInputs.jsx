import React from "react";
import { RefreshCw } from "lucide-react";

export function RetirementInputs({ plan, onChange, onMaritalStatusChange, onRecalculate, onSave, simulating, saving }) {
  const hasSpouse = plan.household.marital_status === "COUPLE" && plan.household.spouse !== null;
  return (
    <section className="stack">
      {/* Household Profile */}
      <div className="panel">
        <div className="panel-header">
          <h3>Household</h3>
        </div>
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "1rem" }}>
          <label>
            Marital Status
            <select
              value={plan.household.marital_status}
              onChange={(e) => onMaritalStatusChange(e.target.value)}
            >
              <option value="SINGLE">Single</option>
              <option value="COUPLE">Couple (Spouse Rollover & Splitting)</option>
            </select>
          </label>

          {plan.household.marital_status === "COUPLE" && !hasSpouse && (
            <div>
              <button type="button" className="secondary" onClick={() => onMaritalStatusChange("COUPLE")}>
                Add Spouse Details
              </button>
            </div>
          )}

          <label>
            Primary Current Age
            <input
              type="number"
              value={plan.household.primary.current_age}
              onChange={(e) =>
                onChange({
                  ...plan,
                  household: {
                    ...plan.household,
                    primary: { ...plan.household.primary, current_age: Number(e.target.value) },
                  },
                })
              }
            />
          </label>

          <label>
            Primary Retirement Age
            <input
              type="number"
              value={plan.household.primary.retirement_age}
              onChange={(e) =>
                onChange({
                  ...plan,
                  household: {
                    ...plan.household,
                    primary: { ...plan.household.primary, retirement_age: Number(e.target.value) },
                  },
                })
              }
            />
          </label>

          <label>
            Life Expectancy (Max 100)
            <input
              type="number"
              value={plan.household.primary.life_expectancy_age}
              onChange={(e) =>
                onChange({
                  ...plan,
                  household: {
                    ...plan.household,
                    primary: { ...plan.household.primary, life_expectancy_age: Number(e.target.value) },
                  },
                })
              }
            />
          </label>

          {hasSpouse && (
            <>
              <label>
                Spouse Current Age
                <input
                  type="number"
                  value={plan.household.spouse.current_age}
                  onChange={(e) =>
                    onChange({
                      ...plan,
                      household: {
                        ...plan.household,
                        spouse: { ...plan.household.spouse, current_age: Number(e.target.value) },
                      },
                    })
                  }
                />
              </label>

              <label>
                Spouse Retirement Age
                <input
                  type="number"
                  value={plan.household.spouse.retirement_age}
                  onChange={(e) =>
                    onChange({
                      ...plan,
                      household: {
                        ...plan.household,
                        spouse: { ...plan.household.spouse, retirement_age: Number(e.target.value) },
                      },
                    })
                  }
                />
              </label>

              <label>
                Spouse Life Expectancy (Max 100)
                <input
                  type="number"
                  value={plan.household.spouse.life_expectancy_age}
                  onChange={(e) =>
                    onChange({
                      ...plan,
                      household: {
                        ...plan.household,
                        spouse: { ...plan.household.spouse, life_expectancy_age: Number(e.target.value) },
                      },
                    })
                  }
                />
              </label>
            </>
          )}

          <label>
            Private Drug Insurance?
            <select
              value={plan.household.has_private_drug_insurance ? "true" : "false"}
              onChange={(e) =>
                onChange({
                  ...plan,
                  household: { ...plan.household, has_private_drug_insurance: e.target.value === "true" },
                })
              }
            >
              <option value="true">Yes (Exempt from RAMQ premium)</option>
              <option value="false">No (Pay RAMQ premium on TP-1)</option>
            </select>
          </label>

          <label>
            Notarized Quebec Will?
            <select
              value={plan.household.has_notarized_will ? "true" : "false"}
              onChange={(e) =>
                onChange({
                  ...plan,
                  household: { ...plan.household, has_notarized_will: e.target.value === "true" },
                })
              }
            >
              <option value="true">Yes (Testament notarié, probate $0)</option>
              <option value="false">No (Witness/Holograph will + court fee)</option>
            </select>
          </label>
        </div>
      </div>

      {/* Account Balances */}
      <div className="panel">
        <div className="panel-header">
          <h3>Savings and property</h3>
        </div>
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "1rem" }}>
          <label>
            RRSP / RRIF Balance
            <input
              type="number"
              value={plan.accounts.rrsp}
              onChange={(e) =>
                onChange({
                  ...plan,
                  accounts: { ...plan.accounts, rrsp: Number(e.target.value) },
                })
              }
            />
          </label>

          <label>
            TFSA Balance
            <input
              type="number"
              value={plan.accounts.tfsa}
              onChange={(e) =>
                onChange({
                  ...plan,
                  accounts: { ...plan.accounts, tfsa: Number(e.target.value) },
                })
              }
            />
          </label>

          {hasSpouse && (
            <>
              <label>
                Spouse RRSP / RRIF Balance
                <input
                  type="number"
                  value={plan.accounts.spouse_rrsp || 0}
                  onChange={(e) =>
                    onChange({
                      ...plan,
                      accounts: { ...plan.accounts, spouse_rrsp: Number(e.target.value) },
                    })
                  }
                />
              </label>

              <label>
                Spouse TFSA Balance
                <input
                  type="number"
                  value={plan.accounts.spouse_tfsa || 0}
                  onChange={(e) =>
                    onChange({
                      ...plan,
                      accounts: { ...plan.accounts, spouse_tfsa: Number(e.target.value) },
                    })
                  }
                />
              </label>
            </>
          )}

          <label>
            Non-Registered Market Value
            <input
              type="number"
              value={plan.accounts.non_reg_market_value}
              onChange={(e) =>
                onChange({
                  ...plan,
                  accounts: { ...plan.accounts, non_reg_market_value: Number(e.target.value) },
                })
              }
            />
          </label>

          <label>
            Non-Registered ACB
            <input
              type="number"
              value={plan.accounts.non_reg_acb}
              onChange={(e) =>
                onChange({
                  ...plan,
                  accounts: { ...plan.accounts, non_reg_acb: Number(e.target.value) },
                })
              }
            />
          </label>

          <label>
            Primary Residence Value
            <input
              type="number"
              value={plan.accounts.primary_residence_value}
              onChange={(e) =>
                onChange({
                  ...plan,
                  accounts: { ...plan.accounts, primary_residence_value: Number(e.target.value) },
                })
              }
            />
          </label>

          <label>
            Mortgage Balance
            <input
              type="number"
              value={plan.accounts.mortgage_balance}
              onChange={(e) =>
                onChange({
                  ...plan,
                  accounts: { ...plan.accounts, mortgage_balance: Number(e.target.value) },
                })
              }
            />
          </label>
        </div>
      </div>

      {/* Spending Curve & RPA */}
      <div className="panel">
        <div className="panel-header">
          <h3>Spending and seniors’ residence</h3>
        </div>
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "1rem" }}>
          <label>
            Annual spending before age 75
            <input
              type="number"
              value={plan.spending.go_go_spending}
              onChange={(e) =>
                onChange({
                  ...plan,
                  spending: { ...plan.spending, go_go_spending: Number(e.target.value) },
                })
              }
            />
          </label>

          <label>
            Annual spending from age 75 to 84
            <input
              type="number"
              value={plan.spending.slow_go_spending}
              onChange={(e) =>
                onChange({
                  ...plan,
                  spending: { ...plan.spending, slow_go_spending: Number(e.target.value) },
                })
              }
            />
          </label>

          <label>
            Annual spending from age 85
            <input
              type="number"
              value={plan.spending.no_go_spending}
              onChange={(e) =>
                onChange({
                  ...plan,
                  spending: { ...plan.spending, no_go_spending: Number(e.target.value) },
                })
              }
            />
          </label>

          <label>
            RPA Transition Age (Optional)
            <input
              type="number"
              placeholder="e.g. 83 (leave blank if none)"
              value={plan.spending.rpa_transition_age ?? ""}
              onChange={(e) =>
                onChange({
                  ...plan,
                  spending: {
                    ...plan.spending,
                    rpa_transition_age: e.target.value ? Number(e.target.value) : null,
                  },
                })
              }
            />
          </label>

          <label>
            Monthly RPA Rent (2026 $)
            <input
              type="number"
              value={plan.spending.monthly_rpa_rent}
              onChange={(e) =>
                onChange({
                  ...plan,
                  spending: { ...plan.spending, monthly_rpa_rent: Number(e.target.value) },
                })
              }
            />
          </label>
        </div>
      </div>

      {/* Pensions & Strategy */}
      <div className="panel">
        <div className="panel-header">
          <h3>Pensions and withdrawal strategy</h3>
        </div>
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "1rem" }}>
          <label>
            Primary QPP Benchmark at 65 ($/mo)
            <input
              type="number"
              step="25"
              value={plan.household.primary.qpp_monthly_at_65}
              onChange={(e) =>
                onChange({
                  ...plan,
                  household: {
                    ...plan.household,
                    primary: { ...plan.household.primary, qpp_monthly_at_65: Number(e.target.value) },
                  },
                })
              }
            />
          </label>

          <label>
            Primary QPP Start Age (60 to 72)
            <input
              type="number"
              min="60"
              max="72"
              value={plan.household.primary.qpp_start_age}
              onChange={(e) =>
                onChange({
                  ...plan,
                  household: {
                    ...plan.household,
                    primary: { ...plan.household.primary, qpp_start_age: Number(e.target.value) },
                  },
                })
              }
            />
          </label>

          <label>
            Primary OAS Start Age (65 to 70)
            <input
              type="number"
              min="65"
              max="70"
              value={plan.household.primary.oas_start_age}
              onChange={(e) =>
                onChange({
                  ...plan,
                  household: {
                    ...plan.household,
                    primary: { ...plan.household.primary, oas_start_age: Number(e.target.value) },
                  },
                })
              }
            />
          </label>

          <label>
            Primary Workplace Pension ($/yr)
            <input
              type="number"
              step="1000"
              value={plan.household.primary.db_pension_annual || 0}
              onChange={(e) =>
                onChange({
                  ...plan,
                  household: {
                    ...plan.household,
                    primary: { ...plan.household.primary, db_pension_annual: Number(e.target.value) },
                  },
                })
              }
            />
          </label>

          <label>
            Primary DB Bridge Pension ($/yr)
            <input
              type="number"
              step="500"
              value={plan.household.primary.db_bridge_annual || 0}
              onChange={(e) =>
                onChange({
                  ...plan,
                  household: {
                    ...plan.household,
                    primary: { ...plan.household.primary, db_bridge_annual: Number(e.target.value) },
                  },
                })
              }
            />
          </label>

          <label>
            Primary DB Indexation
            <select
              value={plan.household.primary.db_indexation || "FULL_CPI"}
              onChange={(e) =>
                onChange({
                  ...plan,
                  household: {
                    ...plan.household,
                    primary: { ...plan.household.primary, db_indexation: e.target.value },
                  },
                })
              }
            >
              <option value="FULL_CPI">Full CPI (100% Inflation Indexed)</option>
              <option value="PARTIAL_CPI">Partial CPI (50% Inflation Indexed)</option>
              <option value="NONE">None (Flat Nominal)</option>
            </select>
          </label>

          {hasSpouse && (
            <>
              <label>
                Spouse QPP Benchmark at 65 ($/mo)
                <input
                  type="number"
                  step="25"
                  value={plan.household.spouse.qpp_monthly_at_65}
                  onChange={(e) =>
                    onChange({
                      ...plan,
                      household: {
                        ...plan.household,
                        spouse: { ...plan.household.spouse, qpp_monthly_at_65: Number(e.target.value) },
                      },
                    })
                  }
                />
              </label>

              <label>
                Spouse QPP Start Age (60 to 72)
                <input
                  type="number"
                  min="60"
                  max="72"
                  value={plan.household.spouse.qpp_start_age}
                  onChange={(e) =>
                    onChange({
                      ...plan,
                      household: {
                        ...plan.household,
                        spouse: { ...plan.household.spouse, qpp_start_age: Number(e.target.value) },
                      },
                    })
                  }
                />
              </label>

              <label>
                Spouse OAS Start Age (65 to 70)
                <input
                  type="number"
                  min="65"
                  max="70"
                  value={plan.household.spouse.oas_start_age}
                  onChange={(e) =>
                    onChange({
                      ...plan,
                      household: {
                        ...plan.household,
                        spouse: { ...plan.household.spouse, oas_start_age: Number(e.target.value) },
                      },
                    })
                  }
                />
              </label>

              <label>
                Spouse Workplace Pension ($/yr)
                <input
                  type="number"
                  step="1000"
                  value={plan.household.spouse.db_pension_annual}
                  onChange={(e) =>
                    onChange({
                      ...plan,
                      household: {
                        ...plan.household,
                        spouse: { ...plan.household.spouse, db_pension_annual: Number(e.target.value) },
                      },
                    })
                  }
                />
              </label>

              <label>
                Spouse DB Bridge Pension ($/yr)
                <input
                  type="number"
                  step="500"
                  value={plan.household.spouse.db_bridge_annual}
                  onChange={(e) =>
                    onChange({
                      ...plan,
                      household: {
                        ...plan.household,
                        spouse: { ...plan.household.spouse, db_bridge_annual: Number(e.target.value) },
                      },
                    })
                  }
                />
              </label>

              <label>
                Spouse DB Indexation
                <select
                  value={plan.household.spouse.db_indexation}
                  onChange={(e) =>
                    onChange({
                      ...plan,
                      household: {
                        ...plan.household,
                        spouse: { ...plan.household.spouse, db_indexation: e.target.value },
                      },
                    })
                  }
                >
                  <option value="FULL_CPI">Full CPI (100% Inflation Indexed)</option>
                  <option value="PARTIAL_CPI">Partial CPI (50% Inflation Indexed)</option>
                  <option value="NONE">None (Flat Nominal)</option>
                </select>
              </label>
            </>
          )}

          <label>
            Strategy Mode
            <select
              value={plan.strategy.mode}
              onChange={(e) =>
                onChange({
                  ...plan,
                  strategy: {
                    ...plan.strategy,
                    mode: e.target.value,
                    withdrawal_priority: e.target.value === "RRSP_MELTDOWN" ? "CLAWBACK_SHIELD" : "STANDARD",
                  },
                })
              }
            >
              <option value="RRSP_MELTDOWN">RRSP Meltdown (Systematic Top-Up)</option>
              <option value="STANDARD">Standard (Ad-Hoc Deficit Pull)</option>
            </select>
          </label>

          <label>
            Meltdown Target Ceiling
            <select
              value={plan.strategy.target_taxable_ceiling_type}
              onChange={(e) =>
                onChange({
                  ...plan,
                  strategy: { ...plan.strategy, target_taxable_ceiling_type: e.target.value },
                })
              }
            >
              <option value="BRACKET_2">Top of the first Québec tax bracket</option>
              <option value="OAS_CLAWBACK">Old Age Security recovery threshold</option>
            </select>
          </label>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.75rem", marginTop: "1.5rem" }}>
          <button
            type="button"
            className="secondary"
            onClick={onRecalculate}
            disabled={simulating}
          >
            <RefreshCw size={14} className={simulating ? "spin" : ""} />
            {simulating ? "Calculating..." : "Recalculate Plan"}
          </button>
          <button type="button" onClick={onSave} disabled={saving}>
            Save Plan Changes
          </button>
        </div>
      </div>
    </section>
  );
}
