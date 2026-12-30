import { translate } from "../i18n.js";
export const projectionModes = [
  ["income", translate("Income")],
  ["spending", translate("Spending")],
  ["netWorth", translate("Net worth")],
  ["accounts", translate("Account balances")],
  ["taxes", translate("Taxes")],
  ["withdrawals", translate("Withdrawals")],
  ["risk", translate("Monte Carlo")],
  ["estate", translate("Estate")],
];

const overlayMeasures = {
  income: ["gross", translate("Gross cash inflow (deterministic projection)")],
  spending: ["spending", translate("Target spending (deterministic projection)")],
  netWorth: ["netWorth", translate("Total net worth (deterministic projection)")],
  accounts: ["portfolio", translate("Liquid portfolio (deterministic projection)")],
  taxes: ["tax", translate("Total taxes & clawbacks (deterministic projection)")],
  withdrawals: ["totalWithdrawals", translate("Total withdrawals (deterministic projection)")],
  risk: ["median", translate("Median simulated liquid balance")],
  estate: ["afterTaxEstate", translate("After-tax inheritance (deterministic projection)")],
};

const incomeSources = [
  ["employment", translate("Employment"), "employment_income"],
  ["qpp", translate("QPP"), "qpp"],
  ["oasGis", translate("OAS & GIS"), "oas_gis"],
  ["pension", translate("Workplace pension"), "db_pension"],
  ["investment", translate("Investment income"), "investment_income"],
  ["registered", translate("RRSP / RRIF / LIF"), "registered_withdrawals"],
  ["nonRegistered", translate("Non-registered withdrawals"), "non_reg_withdrawals"],
  ["tfsa", translate("TFSA withdrawals"), "tfsa_withdrawals"],
  ["other", translate("Other inflows"), "other_inflows"],
];

const accounts = [
  ["tfsa", translate("TFSA"), "tfsa"],
  ["rrsp", translate("RRSP"), "rrsp"],
  ["rrif", translate("RRIF"), "rrif"],
  ["lif", translate("LIF"), "lif"],
  ["nonReg", translate("Non-registered"), "non_reg"],
];

function preparePlan(simulation, today) {
  const result = simulation?.result;
  const rows = new Map((result?.audit_table ?? []).map((row, index) => [row.year, { ...row, index }]));
  const details = new Map((result?.projection_details ?? []).map((row) => [row.year, row]));
  const market = result?.monte_carlo;
  const marketYears = new Map((market?.years ?? []).map((year, index) => [year, index]));
  const inflation = simulation?.plan?.macro?.general_inflation ?? 0;
  const inflationFactor = (index) => (1 + inflation) ** index;
  const convert = (value, index) => value == null ? null : value / (today ? inflationFactor(index) : 1);

  const byYear = (getValue) => (year) => {
    const row = rows.get(year);
    return row ? convert(getValue(row), row.index) : null;
  };
  const detailByYear = (key) => byYear((row) => details.get(row.year)?.[key]);
  const incomeSource = (row, key) => row[key] ?? result?.cash_flow_series?.[key]?.[row.index] ?? 0;
  const percentile = (name) => (year) => {
    const marketIndex = marketYears.get(year);
    if (today && market?.percentiles_real) return market.percentiles_real[name]?.[marketIndex] ?? null;
    return convert(market?.percentiles?.[name]?.[marketIndex], rows.get(year)?.index ?? marketIndex);
  };

  return {
    rows,
    marketYears,
    income: Object.fromEntries(incomeSources.map(([id, , key]) => [id, byYear((row) => incomeSource(row, key))])),
    gross: byYear((row) => incomeSources.reduce((sum, [, , key]) => sum + incomeSource(row, key), 0)),
    tax: byYear((row) => row.total_tax_and_clawback),
    federalTax: byYear((row) => row.federal_tax),
    quebecTax: byYear((row) => row.quebec_tax),
    oasClawback: byYear((row) => row.oas_clawback),
    effectiveTaxRate: (year) => details.get(year)?.effective_tax_rate ?? null,
    spending: byYear((row) => row.target_spending),
    cash: byYear((row) => row.actual_after_tax_cash),
    shortfall: byYear((row) => {
      const gap = row.cash_gap ?? (row.target_spending != null && row.actual_after_tax_cash != null
        ? row.target_spending - row.actual_after_tax_cash : null);
      if (gap == null) return null;
      return gap > inflationFactor(row.index) ? gap : 0;
    }),
    netWorth: byYear((row) => row.total_net_worth),
    assets: detailByYear("assets"),
    liabilities: detailByYear("liabilities"),
    portfolio: byYear((row) => details.get(row.year)?.liquid_portfolio ?? (
      row.total_net_worth != null && row.real_estate_net != null ? row.total_net_worth - row.real_estate_net : null
    )),
    balances: Object.fromEntries(accounts.map(([id, , key]) => [id, detailByYear(`${key}_balance`)])),
    withdrawals: Object.fromEntries(accounts.map(([id, , key]) => [id, detailByYear(`${key}_withdrawals`)])),
    totalWithdrawals: byYear((row) => {
      const detail = details.get(row.year);
      if (!detail) return null;
      const amounts = accounts.map(([, , key]) => detail[`${key}_withdrawals`]);
      return amounts.every((amount) => amount != null) ? amounts.reduce((total, amount) => total + amount, 0) : null;
    }),
    grossEstate: detailByYear("gross_estate"),
    terminalTaxes: detailByYear("terminal_taxes"),
    afterTaxEstate: detailByYear("after_tax_estate"),
    upper: percentile("90th"),
    median: percentile("50th"),
    lower: percentile("10th"),
  };
}

function getOverlaySeries(overlays, today, mode) {
  const [metric, measure] = overlayMeasures[mode];
  const plans = overlays.map(({ simulation, ...entry }) => ({ ...entry, plan: preparePlan(simulation, today) }));
  const years = [...new Set(plans.flatMap(({ plan }) => [...plan.rows.keys(), ...plan.marketYears.keys()]))]
    .sort((a, b) => a - b);

  return {
    measure,
    entries: plans.map(({ id, label, style, plan }) => ({
      id, label, style, kind: "overlay", values: years.map(plan[metric]),
    })).filter(({ values }) => values.some((value) => value != null)),
    years: years.map((year) => ({
      year,
      age: plans.map(({ plan }) => plan.rows.get(year)?.age_primary).find((age) => age != null),
    })),
  };
}

export function getProjectionSeries(simulation, baseline, today, mode, overlays) {
  if (overlays !== undefined) return getOverlaySeries(overlays, today, mode);

  const current = preparePlan(simulation, today);
  const base = preparePlan(baseline, today);
  const years = [...new Set([...current.rows.keys(), ...base.rows.keys()])].sort((a, b) => a - b);
  const entries = [];
  const add = (id, label, valueForYear, { kind = "line", omitZero = false, unit } = {}) => {
    const values = years.map(valueForYear);
    if (values.some((value) => value != null && (!omitZero || value !== 0))) {
      entries.push({ id, label, values, kind, ...(unit && { unit }) });
    }
  };
  const compare = (label, valueForYear) => add("base", `${translate("Base plan ·")} ${label}`, valueForYear, { kind: "comparison" });
  const bars = { kind: "bar", omitZero: true };

  switch (mode) {
    case "income":
      add("gross", translate("Gross cash inflow"), current.gross);
      add("tax", translate("Taxes & clawbacks"), current.tax);
      compare(translate("Gross cash inflow"), base.gross);
      for (const [id, label] of incomeSources) add(id, label, current.income[id], bars);
      break;
    case "spending":
      add("spending", translate("Target spending"), current.spending);
      add("cash", translate("After-tax cash"), current.cash);
      add("shortfall", translate("Spending shortfall"), current.shortfall, { omitZero: true });
      compare(translate("Target spending"), base.spending);
      break;
    case "netWorth":
      add("netWorth", translate("Total net worth"), current.netWorth);
      add("assets", translate("Total assets"), current.assets);
      add("liabilities", translate("Total liabilities"), current.liabilities);
      add("portfolio", translate("Liquid portfolio"), current.portfolio);
      compare(translate("Total net worth"), base.netWorth);
      break;
    case "accounts":
      add("portfolio", translate("Liquid portfolio"), current.portfolio);
      compare(translate("Liquid portfolio"), base.portfolio);
      for (const [id, label] of accounts) add(`${id}${translate("Balance")}`, label, current.balances[id], { omitZero: true });
      break;
    case "taxes":
      add("tax", translate("Total taxes & clawbacks"), current.tax);
      compare(translate("Total taxes & clawbacks"), base.tax);
      add("federalTax", translate("Federal tax"), current.federalTax);
      add("quebecTax", translate("Quebec tax"), current.quebecTax);
      add("oasClawback", translate("OAS clawback"), current.oasClawback);
      add("effectiveTaxRate", translate("Effective tax rate"), current.effectiveTaxRate, { unit: "percent" });
      break;
    case "withdrawals":
      add("totalWithdrawals", translate("Total withdrawals"), current.totalWithdrawals);
      compare(translate("Total withdrawals"), base.totalWithdrawals);
      for (const [id, label] of accounts) add(`${id}${translate("Withdrawals")}`, label, current.withdrawals[id], bars);
      break;
    case "risk":
      add("upper", translate("Favourable (90th percentile)"), current.upper);
      add("median", translate("Median (50th percentile)"), current.median);
      add("lower", translate("Adverse (10th percentile)"), current.lower);
      if (!entries.length) break;
      compare(translate("Median (50th percentile)"), base.median);
      break;
    case "estate":
      add("grossEstate", translate("Gross estate"), current.grossEstate);
      add("terminalTaxes", translate("Terminal taxes"), current.terminalTaxes);
      add("afterTaxEstate", translate("After-tax inheritance"), current.afterTaxEstate);
      compare(translate("After-tax inheritance"), base.afterTaxEstate);
      break;
  }

  return {
    entries,
    years: years.map((year) => ({
      year,
      age: current.rows.get(year)?.age_primary ?? base.rows.get(year)?.age_primary,
    })),
  };
}
