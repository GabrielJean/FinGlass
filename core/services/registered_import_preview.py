from collections import defaultdict
from decimal import Decimal

from core.services.registered_transfers import transfer_memos


AMOUNT_TOLERANCE = Decimal("0.000001")


def registered_import_sort_key(row):
    return tuple(str(row.get(field) or "") for field in ("contribution_date", "contribution_type", "account_name"))


def rrsp_import_flags(row, *, stored=False):
    is_unused = bool(row.get("is_unused"))
    deducted_tax_year = row.get("deducted_tax_year")
    if stored:
        is_unused = is_unused and row["contribution_type"] == "Deposit"
        if is_unused:
            deducted_tax_year = None
    return is_unused, bool(row.get("is_unused_refund")), deducted_tax_year


def mark_registered_replacement_duplicates(rows, *, rrsp=False):
    """Match TFSA/RRSP rows against earlier insertions into the replacement ledger."""
    ledger = defaultdict(list)
    preview = [dict(row, is_duplicate=False, duplicate_reason="", conflict_reason="") for row in rows]
    for index, row in sorted(enumerate(rows), key=lambda indexed: registered_import_sort_key(indexed[1])):
        amount = Decimal(str(row["amount"]))
        minimum = float(amount - AMOUNT_TOLERANCE)
        maximum = float(amount + AMOUNT_TOLERANCE)
        transaction_type = row["contribution_type"]
        account_name = row["account_name"]
        contribution_date = row["contribution_date"]
        memo = row["memo"]
        if transaction_type == "Transfer":
            destination = row["destination_account_name"]
            withdrawal_memo, deposit_memo = transfer_memos(account_name, destination, memo)
            withdrawal_key = contribution_date, account_name, "Withdrawal", withdrawal_memo
            deposit_key = contribution_date, destination, "Deposit", deposit_memo
            groups = defaultdict(list)
            for key in (withdrawal_key, deposit_key):
                for candidate, transfer_id, flags in ledger[key]:
                    if minimum <= float(candidate) <= maximum:
                        groups[transfer_id].append((key, candidate, flags))
            if groups:
                if all(_matches_transfer_pair(pair) for pair in groups.values()):
                    preview[index]["is_duplicate"] = True
                    preview[index]["duplicate_reason"] = "duplicate_in_upload"
                else:
                    preview[index]["conflict_reason"] = (
                        "Incomplete or ambiguous transfer in existing history; reconcile before importing"
                    )
            else:
                empty_flags = (False, False, None) if rrsp else ()
                ledger[withdrawal_key].append((amount, index, empty_flags))
                ledger[deposit_key].append((amount, index, empty_flags))
            continue

        key = contribution_date, account_name, transaction_type, memo
        flags = rrsp_import_flags(row) if rrsp else ()
        if any(minimum <= float(candidate) <= maximum and candidate_flags == flags
               for candidate, _, candidate_flags in ledger[key]):
            preview[index]["is_duplicate"] = True
            preview[index]["duplicate_reason"] = "duplicate_in_upload"
        else:
            stored_flags = rrsp_import_flags(row, stored=True) if rrsp else ()
            ledger[key].append((amount, None, stored_flags))
    return preview


def _matches_transfer_pair(pair):
    if len(pair) != 2:
        return False
    (first_key, first_amount, first_flags), (second_key, second_amount, second_flags) = pair
    if max(first_amount, second_amount) >= Decimal("100000000000000"):
        return False
    # SQLite loads registered amounts at the model field's six decimal places.
    first_amount = first_amount.quantize(AMOUNT_TOLERANCE)
    second_amount = second_amount.quantize(AMOUNT_TOLERANCE)
    return (
        first_key != second_key
        and 0 < first_amount == second_amount < Decimal("100000000000000")
        and not any((*first_flags, *second_flags))
    )
