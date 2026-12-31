import { translate } from "../i18n.js";
// Scenarios store just the assumptions the user changed. All other values follow the base plan.
const equityFields = ["canadian_equities", "us_equities", "intl_equities"];
export const maxAdditionalSavings = 5_000_000;
const withdrawalModes = ["STANDARD", "RRSP_MELTDOWN"];

export function scenarioControls(plan) {
  const { primary, spouse, marital_status } = plan.household;
  const retirement = (person, key, name) => ({
    group: key, key: "retirement_age", label: name, min: Math.min(person.current_age, person.retirement_age),
    max: person.life_expectancy_age, step: 1,
  });
  const monthly = (key, label) => ({
    group: "spending", key, label, min: 0,
    max: Math.max(Math.ceil(plan.spending[key] / 600) * 50 + 15000, Math.ceil(2 * plan.spending[key] / 12000) * 1000),
    step: 50, unit: "$", scale: 12,
  });
  return [
    retirement(primary, "primary", translate("Retirement age")),
    monthly("go_go_spending", translate("Monthly spending · under 75")),
    { group: "macro", key: "general_inflation", label: translate("Inflation"), min: 0, max: 10, step: 0.1, unit: "%", scale: 0.01 },
    { group: "primary", key: "qpp_start_age", label: translate("QPP start age"), min: 60, max: 72, step: 1 },
    { group: "primary", key: "oas_start_age", label: translate("OAS start age"), min: 65, max: 70, step: 1 },
    monthly("slow_go_spending", translate("Monthly spending · 75–84")),
    monthly("no_go_spending", translate("Monthly spending · 85+")),
    { group: "allocation", key: "mer", label: translate("Investment fee (MER)"), min: 0, max: 4, step: 0.05, unit: "%", scale: 0.01 },
    ...(marital_status === "COUPLE" && spouse ? [retirement(spouse, "spouse", translate("Partner retirement age"))] : []),
  ].map(({ group, key, scale = 1, ...settings }) => {
    const section = group === "primary" || group === "spouse" ? plan.household[group] : plan[group];
    return { ...settings, group, key, scale, id: group + "." + key, base: section[key] };
  });
}

export function scenarioPlan(base, changes) {
  const next = { ...base, household: { ...base.household } };
  for (const { id, group, key, min, max, scale } of scenarioControls(base)) {
    const value = changes[id];
    if (!Number.isFinite(value) || value < min * scale || value > max * scale) continue;
    const parent = group === "primary" || group === "spouse" ? next.household : next;
    parent[group] = { ...parent[group], [key]: value };
  }
  // The model uses separate asset classes. Keep the existing equity mix when possible.
  if ([0.3, 0.6, 0.8].includes(changes.equities)) {
    const total = equityFields.reduce((sum, key) => sum + base.allocation[key], 0);
    next.allocation = { ...next.allocation, cash: 0.05, fixed_income: 0.95 - changes.equities };
    for (const key of equityFields) {
      next.allocation[key] = changes.equities * (total > 0 ? base.allocation[key] / total : 1 / 3);
    }
  }
  const { mode, withdrawal_priority, target_taxable_ceiling_type, additional_savings } = changes;
  if (withdrawalModes.includes(mode)) {
    next.strategy = { ...base.strategy, mode, withdrawal_priority: inheritedWithdrawalPriority(base, mode) };
  }
  if (["STANDARD", "CLAWBACK_SHIELD"].includes(withdrawal_priority)) {
    next.strategy = { ...next.strategy, withdrawal_priority };
  }
  if (["BRACKET_2", "OAS_CLAWBACK"].includes(target_taxable_ceiling_type)) {
    next.strategy = { ...next.strategy, target_taxable_ceiling_type };
  }
  if (Number.isFinite(additional_savings) && additional_savings > 0 && additional_savings <= maxAdditionalSavings) {
    next.accounts = {
      ...base.accounts,
      non_reg_market_value: base.accounts.non_reg_market_value + additional_savings,
      non_reg_acb: base.accounts.non_reg_acb + additional_savings,
    };
  }
  return next;
}

export function inheritedWithdrawalPriority(base, mode) {
  if (!withdrawalModes.includes(mode)) return base.strategy.withdrawal_priority;
  return mode === "STANDARD" ? "STANDARD" : "CLAWBACK_SHIELD";
}

export function scenarioDifferences(base, plan) {
  const differences = scenarioControls(base).flatMap((field) => {
    const { id, group, key, label, base: original, scale, unit } = field;
    const section = ["primary", "spouse"].includes(group) ? plan.household[group] : plan[group];
    const value = section[key];
    return value === original ? [] : [{ id, label, value, original, scale, unit }];
  });
  const mix = (allocation) => {
    const percent = (value) => Math.round((value ?? 0) * 100);
    const equities = equityFields.reduce((sum, key) => sum + (allocation[key] ?? 0), 0);
    return `${percent(equities)}${translate("% stocks ·")} ${percent(allocation.fixed_income)}${translate("% bonds ·")} ${percent(allocation.cash)}${translate("% cash")}`;
  };
  if (["cash", "fixed_income", ...equityFields].some((key) => plan.allocation[key] !== base.allocation[key])) {
    differences.push({
      id: "equities", label: translate("Default investment mix"), original: mix(base.allocation), value: mix(plan.allocation),
    });
  }
  const additionalSavings = plan.accounts?.non_reg_market_value - base.accounts?.non_reg_market_value;
  if (additionalSavings > 0) {
    differences.push({ id: "additional_savings", label: translate("Additional upfront savings"), original: 0, value: additionalSavings, unit: "$" });
  }
  if (plan.strategy.mode !== base.strategy.mode || plan.strategy.withdrawal_priority !== base.strategy.withdrawal_priority
    || plan.strategy.target_taxable_ceiling_type !== base.strategy.target_taxable_ceiling_type) {
    const label = (strategy) => [
      strategy.mode === "RRSP_MELTDOWN" ? translate("RRSP meltdown") : translate("Standard"),
      strategy.withdrawal_priority === "CLAWBACK_SHIELD" ? translate(" with clawback shield") : "",
      strategy.mode !== "RRSP_MELTDOWN" ? "" : strategy.target_taxable_ceiling_type === "OAS_CLAWBACK"
        ? translate(" · OAS recovery threshold") : translate(" · Top of first Québec tax bracket"),
    ].join("");
    differences.push({
      id: "mode", label: translate("Withdrawal strategy"), original: label(base.strategy), value: label(plan.strategy),
    });
  }
  return differences;
}

export function appendScenario(library, changes, name) {
  const id = library.items.reduce((max, item) => Math.max(max, item.id), 0) + 1;
  return {
    items: [...library.items, { id, name: name ?? translate("Scenario {number}", { number: id }), changes }],
    activeId: id,
    selectedIds: [...library.selectedIds, id],
  };
}

export function normalizeScenarios(items) {
  const valid = Array.isArray(items) ? items.filter((item) =>
    typeof item?.name === "string" && item.changes && typeof item.changes === "object" && !Array.isArray(item.changes)) : [];
  const reserved = new Set(valid.map((item) => item.id).filter((id) => Number.isSafeInteger(id) && id > 0));
  const used = new Set();
  let next = 1;
  return valid.map((item) => {
    if (reserved.has(item.id) && !used.has(item.id)) {
      used.add(item.id);
      return item;
    }
    while (reserved.has(next)) next++;
    return { ...item, id: next++ };
  });
}

export function scenarioMetrics({ plan, result }, today) {
  const { audit_table: rows = [], scorecard = {}, monte_carlo } = result;
  const factor = (index) => today ? (1 + plan.macro.general_inflation) ** index : 1;
  return {
    taxes: rows.length && rows.every(row => Number.isFinite(row.total_tax_and_clawback))
      ? rows.reduce((total, row, index) => total + row.total_tax_and_clawback / factor(index), 0) : null,
    estate: rows.length && Number.isFinite(scorecard.net_after_tax_estate)
      ? scorecard.net_after_tax_estate / factor(rows.length - 1) : null,
    depletionAge: scorecard.first_depletion_age,
    depletionYear: scorecard.first_depletion_year,
    success: monte_carlo?.probability_of_success,
  };
}
