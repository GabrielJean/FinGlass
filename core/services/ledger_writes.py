from functools import wraps

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import F


def lock_user_writes(user_id):
    # A write before any ledger reads also serializes mutations on SQLite.
    model = get_user_model()
    pk_name = model._meta.pk.name
    model.objects.filter(pk=user_id).update(**{pk_name: F(pk_name)})


def serialize_ledger_mutation(view):
    @wraps(view)
    def wrapped(request, *args, **kwargs):
        if request.method == "GET":
            return view(request, *args, **kwargs)
        with transaction.atomic():
            lock_user_writes(request.user.id)
            return view(request, *args, **kwargs)
    return wrapped
