export const liveFieldLabels = {
  "accounts.rrsp": "RRSP and RRIF savings",
  "accounts.lif": "Life income fund balance",
  "accounts.tfsa": "TFSA savings",
  "accounts.non_reg_market_value": "Non-registered investment value",
  "accounts.non_reg_acb": "Non-registered cost basis",
  "accounts.tfsa_room": "Unused TFSA room",
  "accounts.rrsp_room": "Unused RRSP room",
  "accounts.primary_residence_value": "Primary residence value",
  "accounts.mortgage_balance": "Mortgage balance",
  "accounts.secondary_property_value": "Second property value",
  "household.primary.earned_income_current": "Your annual gross pay",
  "household.primary.annual_investment_contribution": "Your annual investment contribution cap",
  "household.primary.annual_rrsp_contribution": "Your planned annual RRSP contribution",
  "spending.go_go_spending": "Annual spending before age 75",
};

export function liveFieldValue(plan, path) {
  return path.split(".").reduce((section, key) => section?.[key], plan);
}

function replaceField(section, [key, ...rest], value) {
  return { ...section, [key]: rest.length ? replaceField(section[key], rest, value) : value };
}

export function applyLiveValues(plan, suggestions) {
  const reviewed = { ...plan.live_data };
  let next = plan;
  for (const { path, value, source, as_of, detail } of suggestions) {
    if (!Object.hasOwn(liveFieldLabels, path) || !Number.isFinite(value)) continue;
    const current = liveFieldValue(next, path);
    const previous = reviewed[path];
    const manual = previous && current === previous.value ? previous.manual : current;
    reviewed[path] = { value, manual, source, as_of, detail };
    next = replaceField(next, path.split("."), value);
  }
  return { ...next, live_data: reviewed };
}

export function restoreManualValues(plan) {
  const { live_data, ...manual } = plan;
  let next = manual;
  for (const [path, previous] of Object.entries(live_data ?? {})) {
    if (Object.hasOwn(liveFieldLabels, path) && liveFieldValue(next, path) === previous?.value) {
      next = replaceField(next, path.split("."), previous.manual);
    }
  }
  return next;
}
