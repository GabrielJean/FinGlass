from django.db import transaction
from django.db.models import Q

from core.constants import CHEQUING_DEFAULT_PROVIDER
from core.models import ChequingAccount, ChequingTransaction, CreditCardAccount, CreditCardTransaction

from core.services.ledger_writes import lock_user_writes

def credit_card_label_filter(label):
    unlabeled = Q(card_label="") | Q(card_label__isnull=True)
    return Q(card_label=label) | (Q(provider=label) & unlabeled)


def _account_scope(user_id, label, *, credit_card):
    if credit_card:
        return (
            CreditCardAccount.objects.filter(user_id=user_id),
            CreditCardTransaction.objects.filter(credit_card_label_filter(label), user_id=user_id),
            "card_label",
        )
    return (
        ChequingAccount.objects.filter(user_id=user_id),
        ChequingTransaction.objects.filter(user_id=user_id, account_label=label),
        "account_label",
    )


@transaction.atomic
def rename_bank_account(user_id, old_label, new_label, *, credit_card):
    lock_user_writes(user_id)
    accounts, transactions, label_field = _account_scope(user_id, old_label, credit_card=credit_card)
    source = accounts.filter(label=old_label).first()
    if source is None and not transactions.exists():
        return None

    merged = accounts.filter(label=new_label).exists()
    if merged:
        if source is not None:
            source.delete()
    elif source is not None:
        source.label = new_label
        source.save(update_fields=["label"])
    else:
        provider = CHEQUING_DEFAULT_PROVIDER
        if credit_card:
            provider = transactions.order_by("id").values_list("provider", flat=True).first() or "wealthsimple"
        accounts.create(user_id=user_id, label=new_label, provider=provider)

    return transactions.update(**{label_field: new_label}), merged


@transaction.atomic
def delete_bank_account(user_id, label, *, credit_card):
    lock_user_writes(user_id)
    accounts, transactions, _ = _account_scope(user_id, label, credit_card=credit_card)
    account_deleted, _ = accounts.filter(label=label).delete()
    deleted, _ = transactions.delete()
    return deleted, account_deleted
