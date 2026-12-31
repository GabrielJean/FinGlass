import { formatFixed, translate } from "../i18n.js";

// Only the optimizer's search range and methodology contain these server-authored sentences.
export function optimizerMessage(text) {
  const retired = /^Age (\d+) \(already retired\)$/.exec(text);
  if (retired) return translate("Age {age} (already retired)", { age: retired[1] });
  const ages = /^Ages (\d+)–(\d+) in one-year steps, plus the base plan$/.exec(text);
  if (ages) return translate("Ages {start}–{end} in one-year steps, plus the base plan", { start: ages[1], end: ages[2] });
  const benefits = /^Primary QPP ages ([\d–]+) and OAS ages ([\d–]+) in one-year steps, plus the base plan$/.exec(text);
  if (benefits) return translate("Primary QPP ages {qpp} and OAS ages {oas} in one-year steps, plus the base plan", { qpp: benefits[1], oas: benefits[2] });
  const spending = /^\$0–\$([\d,]+)\/month, refined in \$100 steps near the screened threshold, plus the base plan$/.exec(text);
  if (spending) return translate("The search covers $0 to {upper} per month and the base plan. It uses $100 steps near the estimated threshold.", {
    upper: formatFixed(Number(spending[1].replaceAll(",", "")), 0, true),
  });
  const horizon = /^The current draft starts at age (\d+) and projects through age (\d+) with (-?[\d.]+)% expected inflation\.$/.exec(text);
  if (horizon) return translate("The current draft starts at age {start} and projects through age {end} with {rate}% expected inflation.", {
    start: horizon[1], end: horizon[2], rate: formatFixed(Number(horizon[3]), 2),
  });
  const reduction = /^The draft allows a ([\d.]+)% retirement spending reduction after a down market year\. Other inputs follow the draft\.$/.exec(text);
  if (reduction) return translate("The draft allows a {rate}% retirement spending reduction after a down market year. Other inputs follow the draft.", {
    rate: formatFixed(Number(reduction[1]), 2),
  });
  return translate(text);
}
