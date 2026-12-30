import { translate } from "../i18n.js";
import { formatAmountInput } from "./formatters.js";

const amountOrNull = (value) => {
  if (value == null || value === "") return null;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : null;
};

export function getFhsaTransactionDisplay(transaction = {}) {
  const t = transaction || {};
  const derivedAmount = (value) => t.allocation_uncertain === true ? null : amountOrNull(value);
  const labels = { qualifying: translate("Qualifying withdrawal"), taxable: translate("Taxable withdrawal"), designated: translate("Designated withdrawal (RC727)") };
  let classification = null;
  if (t.contribution_type === "Withdrawal") {
    classification = labels[t.withdrawal_classification] ||
      (t.is_qualifying_withdrawal ? labels.qualifying : translate("Unclassified withdrawal"));
    if (t.withdrawal_classification === "designated") {
      classification = t.designated_type === "transfer" ? translate("Designated transfer (RC727)")
        : t.designated_type === "withdrawal" ? translate("Designated withdrawal (RC727)")
        : translate("Designated withdrawal or transfer (RC727; subtype unknown)");
    }
  }
  return {
    classification,
    allocationUncertain: t.allocation_uncertain === true,
    validationError: t.validation_error || null,
    contributionYear: amountOrNull(t.contribution_year),
    contributionClassification: t.contribution_type === "Withdrawal" || t.allocation_uncertain === true ? null : (t.contribution_classification || null),
    regularAmount: derivedAmount(t.regular_amount),
    reParticipationAmount: derivedAmount(t.re_participation_amount),
    excessAmount: derivedAmount(t.excess_amount),
    excessCorrectionAmount: derivedAmount(t.excess_correction_amount),
    taxableAmount: amountOrNull(t.taxable_amount),
    reParticipationRoomGenerated: derivedAmount(t.re_participation_room_generated),
    reParticipationAvailableYear: derivedAmount(t.re_participation_available_year),
  };
}

export function getFhsaEditForm(t) {
  return {
    account_id: t.fhsa_account_id ?? "",
    contribution_date: t.contribution_date ?? "",
    amount: formatAmountInput(t.amount),
    contribution_type: t.contribution_type,
    contribution_source: t.contribution_source || "",
    withdrawal_classification: t.withdrawal_classification || (t.is_qualifying_withdrawal ? "qualifying" : ""),
    designated_type: t.designated_type || "",
    memo: t.memo || "",
  };
}

export function buildFhsaContributionPayload(form) {
  const isWithdrawal = form.contribution_type === "Withdrawal";
  return {
    fhsa_account_id: Number(form.account_id),
    contribution_date: form.contribution_date,
    amount: Number(form.amount),
    contribution_type: form.contribution_type,
    ...(isWithdrawal ? { withdrawal_classification: form.withdrawal_classification } : {}),
    ...(!isWithdrawal && form.contribution_source ? { contribution_source: form.contribution_source } : {}),
    ...(isWithdrawal && form.withdrawal_classification === "designated" && form.designated_type ? { designated_type: form.designated_type } : {}),
    ...(form.record_historical === true ? { record_historical: true } : {}),
    is_qualifying_withdrawal: isWithdrawal && form.withdrawal_classification === "qualifying",
    memo: form.memo,
  };
}

export function getFhsaSummaryDisplay(summary = {}) {
  summary = summary || {};
  const value = (amount) => summary.room_calculation_uncertain !== false ? null : amountOrNull(amount);
  return {
    regularRoomRemaining: value(summary.regular_room_remaining),
    reParticipationRoomRemaining: value(summary.re_participation_room_remaining),
    lifetimeRemaining: value(summary.lifetime_contribution_remaining),
    regularContributions: value(summary.regular_contributions),
    reParticipationContributions: value(summary.re_participation_contributions),
    excess: value(summary.excess_contributions),
  };
}
