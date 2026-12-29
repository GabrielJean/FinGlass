from django.contrib.auth import get_user_model
from django.db import transaction

from core.constants import DEFAULT_FEATURE_SETTINGS
from core.models import AppSetting
from core.services.ledger_writes import lock_user_writes

_TIP_DISMISSAL_PREFIX = "tip.dismissed."
_TIP_IDS = frozenset({
    "overview",
    "holdings",
    "acb",
    "chequing",
    "credit-card",
    "paychecks",
    "tfsa",
    "rrsp",
    "fhsa",
    "net-worth",
    "retirement",
    "import",
    "backup",
    "settings",
    "admin",
})


def parse_setting_bool(value):
    if isinstance(value, bool):
        return value
    normalized = str(value or "").strip().lower()
    return normalized in {"1", "true", "yes", "on"}


def get_feature_settings(user):
    settings = dict(DEFAULT_FEATURE_SETTINGS)
    rows = AppSetting.objects.filter(user=user, key__startswith="feature.").values("key", "value")
    for row in rows:
        key = str(row.get("key") or "")
        feature = key.removeprefix("feature.")
        if feature in settings:
            settings[feature] = parse_setting_bool(row.get("value"))
    return settings


@transaction.atomic
def update_feature_settings(user, raw_features, *, complete_onboarding=False):
    if not isinstance(raw_features, dict):
        raise ValueError("features object is required")

    for feature in raw_features:
        if feature not in DEFAULT_FEATURE_SETTINGS:
            raise ValueError(f"Unsupported feature: {feature}")

    lock_user_writes(user.pk)
    current = get_feature_settings(user)
    if complete_onboarding:
        completed = (
            get_user_model().objects.filter(pk=user.pk, needs_feature_setup=True)
            .update(needs_feature_setup=False)
        )
        if not completed:
            return current

    for feature, value in raw_features.items():
        current[feature] = parse_setting_bool(value)

    for feature, enabled in current.items():
        AppSetting.objects.update_or_create(
            user=user,
            key=f"feature.{feature}",
            defaults={"value": "1" if enabled else "0"},
        )

    return current


def get_dismissed_tips(user):
    keys = AppSetting.objects.filter(
        user=user, key__startswith=_TIP_DISMISSAL_PREFIX
    ).values_list("key", flat=True)
    dismissed = {key.removeprefix(_TIP_DISMISSAL_PREFIX) for key in keys}
    return sorted(dismissed & _TIP_IDS)


@transaction.atomic
def dismiss_tip(user, tip):
    if not isinstance(tip, str) or tip not in _TIP_IDS:
        raise ValueError("Unknown tip")

    lock_user_writes(user.pk)
    AppSetting.objects.get_or_create(
        user=user,
        key=f"{_TIP_DISMISSAL_PREFIX}{tip}",
        defaults={"value": "1"},
    )
    return get_dismissed_tips(user)


@transaction.atomic
def reset_dismissed_tips(user):
    lock_user_writes(user.pk)
    AppSetting.objects.filter(user=user, key__startswith=_TIP_DISMISSAL_PREFIX).delete()
    return []
